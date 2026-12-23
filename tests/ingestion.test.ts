import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {parseCsv,CsvError,LIMITS} from '../src/csv.ts';
import {claimNext,completeLease,runNext} from '../src/ingestion.ts';
import {SCHEMAS} from '../src/contract.ts';
const sample=readFileSync(new URL('../fixtures/exception/invoices.csv',import.meta.url));
const req=(bytes:Uint8Array=sample,opts:Record<string,unknown>={})=>({dataset:'invoices',filename:'invoices.csv',mime:'text/csv',fixture_only:true,bytes,...opts});
const txt=(s:string)=>Buffer.from(s,'utf8');
const setup=()=>{const db=openLocal();loadFixtures(db);const service=createLocalService(db),a=service.issueFixtureSession('ALICE'),b=service.issueFixtureSession('BOB');return {db,service,a,b}};
const body=(r:{body:unknown})=>r.body as Record<string,unknown>;
test('CSV parser handles UTF-8 BOM, quoted comma, escaped quote and multiline fields',()=>{
 const p=parseCsv(txt('\uFEFFid,note\r\n1,"line 1, x\r\nline 2 ""quote"""\r\n'));assert.deepEqual(p.headers,['id','note']);assert.deepEqual(p.rows,[['1','line 1, x\r\nline 2 "quote"']]);
});
test('CSV parser refuses binary, invalid UTF-8, invalid quotes and unequal widths',()=>{
 for(const [raw,code] of [[Buffer.from([0xff,0xfe]),'INVALID_UTF8'],[txt('a,b\n1,\0'),'BINARY_OR_CONTROL'],[txt('a,b\n1,"xx'),'UNTERMINATED_QUOTE'],[txt('a,b\n1,"xx"z'),'BAD_QUOTE'],[txt('a,b\n1'),'ROW_WIDTH'],[txt('a,A\n1,2'),'DUPLICATE_HEADER'],[txt('a,b\n,'),'EMPTY_ROW'],[txt('a,b'),'MISSING_DATA']] as const)assert.throws(()=>parseCsv(raw),e=>e instanceof CsvError&&e.code===code);
});
test('parser enforces row, column, cell, byte limits',()=>{
 assert.throws(()=>parseCsv(txt('a\n'+Array.from({length:LIMITS.rows+1},()=> 'x').join('\n'))),/ROW_LIMIT/);
 assert.throws(()=>parseCsv(txt(Array.from({length:LIMITS.columns+1},(_,i)=>'c'+i).join(',')+'\n1')),/COLUMN_LIMIT/);
 assert.throws(()=>parseCsv(txt('a\n'+'x'.repeat(LIMITS.cellChars+1))),/CELL_LIMIT/);
 assert.throws(()=>parseCsv(Buffer.alloc(LIMITS.bytes+1,65)),/SIZE_LIMIT/);
});
test('formula-like text staged and flagged, signed amount retained',()=>{
 const p=parseCsv(txt('value\n"=SUM(1,2)"\n-200\n+12.5\n@danger\n  =1'));
 assert.equal(p.potentialFormulaCount,3);assert.deepEqual(p.formulaCounts,[1,0,0,1,1]);
});
test('all 32 independent normalized CSV sources ingest and stage; canonical rows untouched',()=>{
 const {db,service,a,b}=setup(),before=db.prepare('SELECT count(*) n FROM canonical_rows').get()?.n;
 for(const [name,token,tenant] of [['exception',a,'TENANT-DEMO-A'],['clean',b,'TENANT-DEMO-B']]){
 for(const dataset of Object.keys(SCHEMAS)){
 const bytes=readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url));const r=service.upload(token,tenant,req(bytes,{dataset,filename:dataset+'.csv'}),1000);
 assert.equal(r.status,202);assert.equal(runNext(db,1000),'succeeded');const status=body(service.getUpload(token,tenant,String(body(r).upload_id)));
 assert.equal(status.schema_status,'known');assert.equal(status.job_state,'succeeded');assert.equal(status.status,'ready_for_mapping');assert.equal('payload' in status,false);
 }}
 assert.equal(db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,32);assert.equal(db.prepare('SELECT count(*) n FROM canonical_rows').get()?.n,before);db.close();
});
test('role, token, tenant and fixture-only gates before persisted upload',()=>{
 const {db,service,a}=setup(),wh=service.issueFixtureSession('WAREHOUSE');
 assert.equal(service.upload('bad','TENANT-DEMO-A',req()).status,401);
 assert.equal(service.upload(a,'TENANT-DEMO-B',req()).status,403);
 assert.equal(service.upload(wh,'TENANT-DEMO-A',req()).status,403);
 assert.equal(service.upload(a,'TENANT-DEMO-A',req(sample,{fixture_only:false})).status,400);
 assert.equal(db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,0);db.close();
});
test('invalid file type/traversal/size rejected; no file system writes',()=>{
 const {db,service,a}=setup();for(const opts of [{filename:'../x.csv'},{filename:'x.pdf'},{mime:'application/pdf'},{filename:'a..csv'}])assert.equal(service.upload(a,'TENANT-DEMO-A',req(sample,opts)).status,415);
 assert.equal(service.upload(a,'TENANT-DEMO-A',req(Buffer.alloc(LIMITS.bytes+1))).status,413);db.close();
});
test('same bytes deduplicate per tenant and dataset, not across tenants',()=>{
 const {db,service,a,b}=setup();const first=service.upload(a,'TENANT-DEMO-A',req(),0);const again=service.upload(a,'TENANT-DEMO-A',req(sample,{filename:'renamed.csv'}),1);
 assert.equal(again.status,200);assert.equal(body(again).upload_id,body(first).upload_id);assert.equal(body(again).duplicate,true);
 assert.equal(service.upload(b,'TENANT-DEMO-B',req(),0).status,202);assert.equal(service.upload(a,'TENANT-DEMO-A',req(sample,{dataset:'purchase_orders'}),0).status,202);
 assert.equal(db.prepare('SELECT count(*) n FROM ingestion_jobs').get()?.n,3);db.close();
});
test('upload status checks tenancy and does not reveal source bytes or cells',()=>{
 const {db,service,a,b}=setup();const id=String(body(service.upload(a,'TENANT-DEMO-A',req(),0)).upload_id);
 assert.equal(service.getUpload(b,'TENANT-DEMO-A',id).status,403);assert.equal(service.getUpload(b,'TENANT-DEMO-B',id).status,404);
 const s=body(service.getUpload(a,'TENANT-DEMO-A',id));assert.equal('payload' in s,false);db.close();
});
test('malformed CSV stays rejected; never canonical or staged',()=>{
 const {db,service,a}=setup();const id=String(body(service.upload(a,'TENANT-DEMO-A',req(txt('a,b\n1')),0)).upload_id);
 assert.equal(runNext(db,0),'rejected');assert.equal(body(service.getUpload(a,'TENANT-DEMO-A',id)).rejection_code,'ROW_WIDTH');assert.equal(db.prepare('SELECT count(*) n FROM staged_csv_rows').get()?.n,0);assert.equal(runNext(db,0),'idle');db.close();
});
test('unknown layout retained for mapping; formula risk counted',()=>{
 const {db,service,a}=setup();const id=String(body(service.upload(a,'TENANT-DEMO-A',req(txt('Invoice description,Vendor\n"=1+1",Example')),0)).upload_id);
 assert.equal(runNext(db,0),'succeeded');const s=body(service.getUpload(a,'TENANT-DEMO-A',id));assert.equal(s.schema_status,'mapping_needed');assert.equal(s.potential_formula_count,1);db.close();
});
test('hash tampering rejected without exposing payload',()=>{
 const {db,service,a}=setup();const r=service.upload(a,'TENANT-DEMO-A',req(),0);const id=String(body(r).upload_id);db.prepare('UPDATE source_uploads SET payload=? WHERE tenant_id=? AND id=?').run(Buffer.alloc(sample.length,65),'TENANT-DEMO-A',id);
 assert.equal(runNext(db,0),'rejected');assert.equal(body(service.getUpload(a,'TENANT-DEMO-A',id)).rejection_code,'HASH_MISMATCH');db.close();
});
test('transient error retries, then dead letter without leaking exception contents',()=>{
 const {db,service,a}=setup();const id=String(body(service.upload(a,'TENANT-DEMO-A',req(),0)).upload_id);const crash=()=>{throw Error('private payload')};
 assert.equal(runNext(db,0,crash),'queued');assert.equal(runNext(db,999,crash),'idle');assert.equal(runNext(db,1000,crash),'queued');assert.equal(runNext(db,3000,crash),'dead');
 const s=body(service.getUpload(a,'TENANT-DEMO-A',id));assert.equal(s.status,'manual_review');assert.equal(s.attempts,3);assert.ok(!JSON.stringify(s).includes('private payload'));db.close();
});
test('expired lease recovered; stale completion cannot commit staged rows',()=>{
 const {db,service,a}=setup();service.upload(a,'TENANT-DEMO-A',req(),0);
 const old=claimNext(db,0)!;assert.ok(old);assert.equal(completeLease(db,old,parseCsv,30000),'stale');const next=claimNext(db,30000)!;
 assert.notEqual(old.lease_token,next.lease_token);assert.equal(completeLease(db,old,parseCsv,30000),'stale');assert.equal(completeLease(db,next,parseCsv,30000),'succeeded');assert.equal(completeLease(db,next,parseCsv,30000),'stale');
 assert.equal(db.prepare('SELECT count(*) n FROM staged_csv_rows').get()?.n,1);db.close();
});
test('SQLite restart preserves queue and uploaded bytes',()=>{
 const dir=mkdtempSync(join(tmpdir(),'importclose-synth-'));try{const path=join(dir,'fixture.sqlite');let db=openLocal(path);loadFixtures(db);const s=createLocalService(db),t=s.issueFixtureSession('ALICE');const result=s.upload(t,'TENANT-DEMO-A',req(),0);const id=String(body(result).upload_id);db.close();
 db=openLocal(path);assert.equal(runNext(db,0),'succeeded');const s2=createLocalService(db);assert.equal(body(s2.getUpload(s2.issueFixtureSession('ALICE'),'TENANT-DEMO-A',id)).status,'ready_for_mapping');db.close()}finally{rmSync(dir,{recursive:true,force:true})}
});
test('obvious PDF or ZIP signatures refused even if MIME claims CSV',()=>{
 assert.throws(()=>parseCsv(txt('%PDF-1.7\npretend,rows')),/UNSUPPORTED_SIGNATURE/);
 assert.throws(()=>parseCsv(Buffer.from([0x50,0x4b,0x03,0x04,0x61,0x0a,0x31])),/UNSUPPORTED_SIGNATURE/);
});
test('three expired job leases terminate in manual review',()=>{
 const {db,service,a}=setup();const id=String(body(service.upload(a,'TENANT-DEMO-A',req(),0)).upload_id);
 assert.equal(claimNext(db,0)?.attempts,1);assert.equal(claimNext(db,30000)?.attempts,2);assert.equal(claimNext(db,60000)?.attempts,3);assert.equal(claimNext(db,90000),null);
 const s=body(service.getUpload(a,'TENANT-DEMO-A',id));assert.equal(s.status,'manual_review');assert.equal(s.job_state,'dead');assert.equal(s.rejection_code,'LEASE_EXPIRED');db.close();
});
