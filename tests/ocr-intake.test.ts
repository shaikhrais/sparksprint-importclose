import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
import {OCR_DATASETS,makeFixtureScan,prepareScan,fixtureReviewerDecisions} from '../src/ocr-import.ts';
import {createLocalService} from '../src/store.ts';
import {canonicalKey,type Dataset,type Row} from '../src/contract.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',date='2026-12-23';
const hash=(x:Uint8Array|string)=>createHash('sha256').update(x).digest('hex');
async function setup(preload=false,dir?:string){
 const p=createPortal(preload,dir);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const a=p.server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
 async function call(path:string,cookie='',body?:unknown,origin=base){
  const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 return {...p,call,login};
}
type Portal=Awaited<ReturnType<typeof setup>>;
async function verify(p:Portal,cookie:string,name:'exception'|'clean',dataset:typeof OCR_DATASETS[number]){
 const d=await p.call('/api/ocr/prepare',cookie,{dataset});assert.equal(d.status,200);
 const preview=prepareScan(makeFixtureScan(name,dataset));
 assert.equal(d.json.review_digest,preview.review_digest);
 const decisions=fixtureReviewerDecisions(name,preview);
 const r=await p.call('/api/ocr/review',cookie,{dataset,digest:d.json.review_digest,decisions});assert.equal(r.status,200,JSON.stringify(r.json));return r.json;
}
const imports=(p:Portal,tenant:string)=>p.db.prepare('SELECT * FROM ocr_import_links WHERE tenant_id=? ORDER BY dataset').all(tenant);
const counts=(p:Portal,tenant:string)=>Object.fromEntries(['source_uploads','ingestion_jobs','mapping_versions','promotion_batches','promotion_uploads','promotion_rows','canonical_rows','source_files','reconciliation_runs','portal_publications','ocr_import_links'].map(t=>[t,p.db.prepare('SELECT count(*) n FROM '+t+' WHERE tenant_id=?').get(tenant)?.n]));
function verifyLineage(p:Portal,name:'exception'|'clean',tenant:string,mode:'inserted'|'unchanged'){
 const links=imports(p,tenant);assert.equal(links.length,3);assert.equal(new Set(links.map(e=>e.batch_id)).size,1);
 for(const link of links){
  const e=p.db.prepare('SELECT d.original_bytes,d.image_bytes,d.receipt_json,e.approval_json,e.derived_bytes,e.approval_digest,u.payload,u.sha256,r.row_key,r.revision,r.disposition,r.logical_row,c.source_id AS canonical_source,p.source_id AS imported_source,c.body FROM ocr_documents d JOIN ocr_review_events e USING(tenant_id,dataset,review_digest) JOIN ocr_import_links l USING(tenant_id,dataset,review_digest,approval_digest) JOIN source_uploads u ON u.tenant_id=l.tenant_id AND u.id=l.upload_id JOIN promotion_uploads p ON p.tenant_id=u.tenant_id AND p.upload_id=u.id JOIN promotion_rows r ON r.tenant_id=u.tenant_id AND r.upload_id=u.id JOIN canonical_rows c ON c.tenant_id=r.tenant_id AND c.dataset=r.dataset AND c.row_key=r.row_key AND c.revision=r.revision WHERE d.tenant_id=? AND d.dataset=?').get(tenant,link.dataset)!;
  const receipt=JSON.parse(String(e.receipt_json)),approval=JSON.parse(String(e.approval_json));
  assert.equal(hash(e.original_bytes as Uint8Array),receipt.original_sha);assert.equal(hash(e.image_bytes as Uint8Array),receipt.image_sha);assert.equal(hash(String(e.receipt_json)),link.review_digest);assert.equal(hash(String(e.approval_json)),link.approval_digest);assert.equal(hash(e.derived_bytes as Uint8Array),e.sha256);assert.ok(Buffer.from(e.payload as Uint8Array).equals(Buffer.from(e.derived_bytes as Uint8Array)));assert.equal(approval.derived_sha,e.sha256);
  assert.equal(e.revision,1);assert.equal(e.disposition,mode);assert.equal(e.logical_row,2);
  assert.equal(e.canonical_source===e.imported_source,mode==='inserted');
  const packet=JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8')),dataset=String(link.dataset) as Dataset,row=packet.datasets[dataset][0] as Row;
  assert.deepEqual(JSON.parse(String(e.body)),row);assert.equal(e.row_key,canonicalKey(dataset,row));
 }
}
test('W18 fresh tenant: all three verified scans gate atomic intake, rollback, OCR-first canonical sources, report and idempotence',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('admin-b');
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,409);
  assert.equal((await p.call('/api/ocr/import',c,{as_of:date})).status,403);
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date,tenant:B})).status,400);
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date},'https://example.invalid')).status,403);
  for(const d of OCR_DATASETS)await verify(p,a,'exception',d);
  // A queued job in another tenant must remain untouched during this transaction.
  const service=createLocalService(p.db),otherToken=service.issueFixtureSession('BOB');
  const queued=service.upload(otherToken,B,{dataset:'invoices',filename:'invoices.csv',mime:'text/csv',fixture_only:true,bytes:readFileSync(new URL('../fixtures/clean/invoices.csv',import.meta.url))});
  assert.equal(queued.status,202);service.revoke(otherToken);
  const before=counts(p,A),other=counts(p,B);assert.equal(before.source_uploads,0);
  assert.equal((await p.call('/api/ocr/import',b,{as_of:date})).status,409);
  // Inject a failure right at publication, after all ingestion, mapping and link writes.
  p.db.exec("CREATE TRIGGER w18_fail_publication BEFORE INSERT ON portal_publications WHEN NEW.tenant_id='TENANT-DEMO-A' BEGIN SELECT RAISE(ABORT,'synthetic fault'); END;");
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,500);
  assert.deepEqual(counts(p,A),before);assert.deepEqual(counts(p,B),other);
  assert.ok((await p.call('/api/ocr/queue',c)).json.documents.every(d=>d.status==='verified_sample'));
  p.db.exec('DROP TRIGGER w18_fail_publication');
  const r=await p.call('/api/ocr/import',a,{as_of:date});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.source_mode,'ocr_first');assert.equal(r.json.documents,3);assert.equal(r.json.candidate_count,9);assert.equal(r.json.revised,0);assert.equal(r.json.unchanged,0);
  const dashboard=(await p.call('/api/dashboard',c)).json;assert.equal(dashboard.reports[3].outputs.layer_summary.length,10);assert.equal(dashboard.reports[3].outputs.landed_costs[0].total_minor,'2311000');assert.deepEqual(dashboard.progress,{expected:16,staged:16,promoted:16,reported:true});
  verifyLineage(p,'exception',A,'inserted');assert.equal(counts(p,A).source_uploads,16);
  assert.equal(p.db.prepare("SELECT state FROM ingestion_jobs WHERE tenant_id=?").get(B)?.state,'queued');
  const finding=dashboard.reports.flatMap(run=>run.findings.map(f=>({...f,run_id:run.run_id}))).find(f=>f.evidence.some(e=>OCR_DATASETS.includes(e.dataset)));
  assert.ok(finding);const path='/api/evidence?run_id='+finding.run_id+'&issue_id='+finding.issue_id;
  const ev=await p.call(path,a);assert.equal(ev.status,200);assert.ok(ev.json.evidence.some(e=>e.ocr_lineage?.some(l=>l.disposition==='inserted'&&l.batch_id===r.json.batch_id)));
  assert.equal((await p.call(path,c)).status,403);
  assert.equal(p.db.prepare("SELECT count(*) n FROM source_uploads WHERE tenant_id=? AND dataset IN ('invoices','receipts','customs') AND filename=dataset||'.csv'").get(A)?.n,0);
  const after=counts(p,A);assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.duplicate,true);assert.deepEqual(counts(p,A),after);assert.deepEqual(counts(p,B),other);
  assert.equal((await p.call('/api/stage',a,{})).status,200);assert.equal((await p.call('/api/promote',a,{})).json.duplicate,true);assert.deepEqual(counts(p,A),after);
  assert.ok((await p.call('/api/ocr/queue',c)).json.documents.every(d=>d.status==='imported_sample'&&Object.keys(d).length===3));
  assert.throws(()=>p.db.exec('UPDATE ocr_documents SET receipt_json=receipt_json'));assert.throws(()=>p.db.exec('DELETE FROM ocr_review_events'));assert.throws(()=>p.db.exec('DELETE FROM ocr_import_links'));
 }finally{await p.close()}
});
test('W18 preloaded tenant: supplementary evidence never duplicates canonical rows or revises existing reports; clean case remains zero candidates',async()=>{
 const p=await setup(true);try{
  const b=await p.login('admin-b'),c=await p.login('customer-b'),before=(await p.call('/api/dashboard',c)).json,base=counts(p,B);
  for(const d of OCR_DATASETS)await verify(p,b,'clean',d);
  const r=await p.call('/api/ocr/import',b,{as_of:date});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.source_mode,'supplemental_evidence');assert.equal(r.json.candidate_count,0);assert.equal(r.json.unchanged,3);assert.equal(r.json.inserted,0);assert.equal(r.json.revised,0);
  const after=counts(p,B);assert.equal(after.canonical_rows,base.canonical_rows);assert.equal(after.source_uploads,Number(base.source_uploads)+3);assert.equal(after.reconciliation_runs,base.reconciliation_runs);assert.deepEqual((await p.call('/api/dashboard',c)).json,before);
  verifyLineage(p,'clean',B,'unchanged');validateFixtureStorage(p.db,false);
 }finally{await p.close()}
});
test('W18 durable reviews survive restart and approved set plus published source lineage survives backup and restore',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ic-w18-'));const dir=join(root,'primary'),backup=join(root,'backup'),restore=join(root,'restore');
 let p=await setup(false,dir);try{
  let a=await p.login('admin-a');for(const d of OCR_DATASETS)await verify(p,a,'exception',d);
  const original=(await p.call('/api/ocr/queue',a)).json;
  await p.close();p=await setup(false,dir);assert.equal((await p.call('/api/ocr/queue',a)).status,401);a=await p.login('admin-a');
  assert.deepEqual((await p.call('/api/ocr/queue',a)).json,original);
  const r=await p.call('/api/ocr/import',a,{as_of:date});assert.equal(r.status,200,JSON.stringify(r.json));const prior=(await p.call('/api/dashboard',a)).json;
  await backupFixtureDatabase(p.db,backup);restoreFixtureDatabase(backup,restore);
  await p.close();p=await setup(false,restore);a=await p.login('admin-a');
  assert.deepEqual((await p.call('/api/dashboard',a)).json,prior);verifyLineage(p,'exception',A,'inserted');
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.duplicate,true);
  // Corrupt a stored scan after bypassing its immutable trigger: admission must fail closed.
  p.db.exec('DROP TRIGGER ocr_documents_no_update');
  p.db.prepare("UPDATE ocr_documents SET image_bytes=zeroblob(length(image_bytes)) WHERE tenant_id=? AND dataset='invoices'").run(A);
  await p.close();await assert.rejects(async()=>setup(false,restore),/OCR_STORED_EVIDENCE_MISMATCH/);
 }finally{if(p.server.listening)await p.close();rmSync(root,{recursive:true,force:true})}
});
test('W18 wrong syntactically valid sample correction not admitted; replacement durable and prevents import',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ic-w18-reject-'));let p=await setup(false,root);
 try{
  let a=await p.login('admin-a');const doc=(await p.call('/api/ocr/prepare',a,{dataset:'receipts'})).json;
  const decisions=fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception','receipts'))).map(d=>d.field==='receipt_id'?{...d,value:'WRONG-1',reason:'Deliberately incorrect fixture'}:d);
  const result=await p.call('/api/ocr/review',a,{dataset:'receipts',digest:doc.review_digest,decisions});assert.equal(result.status,422);assert.equal(result.json.error,'OCR_APPROVAL_NOT_BUNDLED_FIXTURE');
  assert.equal(p.db.prepare('SELECT count(*) n FROM ocr_review_events').get()?.n,0);
  assert.equal((await p.call('/api/ocr/return',a,{dataset:'receipts',digest:doc.review_digest,reason:'Unreadable fictional receiving scan'})).status,200);
  await p.close();p=await setup(false,root);a=await p.login('admin-a');assert.equal((await p.call('/api/ocr/queue',a)).json.documents.find(d=>d.dataset==='receipts').status,'needs_replacement');
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,409);assert.equal(counts(p,A).source_uploads,0);
 }finally{if(p.server.listening)await p.close();rmSync(root,{recursive:true,force:true})}
});
