import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createPortal} from '../src/portal.ts';
import {openFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
import {loadFixtures} from '../src/store.ts';
import {OCR_DATASETS,makeFixtureScan,prepareScan,getScanImage,fixtureReviewerDecisions,approveScan,fixtureVersionRow} from '../src/ocr-import.ts';
import {canonicalKey} from '../src/contract.ts';
import {createHash} from 'node:crypto';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',date='2026-12-23',hash=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex');
type DS=typeof OCR_DATASETS[number];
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
async function verify(p:Portal,cookie:string,name:'exception'|'clean',dataset:DS,version=1){
 const d=await p.call('/api/ocr/prepare',cookie,{dataset});assert.equal(d.status,200);assert.equal(d.json.document_version,version);
 const preview=prepareScan(makeFixtureScan(name,dataset,undefined,version));assert.equal(d.json.review_digest,preview.review_digest);
 const decisions=fixtureReviewerDecisions(name,preview,version),payload={dataset,digest:d.json.review_digest,decisions};
 const r=await p.call('/api/ocr/review',cookie,payload);assert.equal(r.status,200,JSON.stringify(r.json));return {doc:r.json,payload};
}
const counts=(p:Portal,t:string)=>Object.fromEntries(['source_uploads','ingestion_jobs','mapping_versions','promotion_batches','promotion_uploads','promotion_rows','canonical_rows','source_files','reconciliation_runs','portal_publications','ocr_import_links','ocr_import_publications'].map(x=>[x,p.db.prepare('SELECT count(*) n FROM '+x+' WHERE tenant_id=?').get(t)?.n]));
const codes=(d:any)=>d.reports.flatMap(r=>r.findings.map(f=>f.rule_code)).sort();
test('W19 all three approved amendments: preserve base scans, stale-review rejection, atomic retry, exact canonical versions and historical report scope',async()=>{
 const p=await setup(false);try{
  let a=await p.login('admin-a');const b=await p.login('admin-b'),c=await p.login('customer-a');
  const original=new Map<DS,any>();
  for(const dataset of OCR_DATASETS)original.set(dataset,await verify(p,a,'exception',dataset));
  const initial=await p.call('/api/ocr/import',a,{as_of:date});assert.equal(initial.status,200);assert.equal(initial.json.candidate_count,9);
  const old=(await p.call('/api/dashboard',c)).json,oldId=initial.json.publication_id;assert.equal(old.reports[3].outputs.landed_costs[0].accepted_qty,'955');
  const invoice=original.get('invoices'),reason='Controlled corrected supplier invoice';
  const replacement={dataset:'invoices',digest:invoice.doc.review_digest,reason};
  assert.equal((await p.call('/api/ocr/replace',c,replacement)).status,403);assert.equal((await p.call('/api/ocr/replace',b,replacement)).status,404);
  assert.equal((await p.call('/api/ocr/replace',a,{...replacement,reason:'short'})).status,400);assert.equal((await p.call('/api/ocr/replace',a,{...replacement,bytes:'x'})).status,400);assert.equal((await p.call('/api/ocr/replace',a,replacement,'https://example.invalid')).status,403);
  const v2=await p.call('/api/ocr/replace',a,replacement);assert.equal(v2.status,200);assert.equal(v2.json.document_version,2);assert.equal(v2.json.parent_digest,invoice.doc.review_digest);assert.equal(v2.json.status,'awaiting_review');assert.notEqual(v2.json.receipt.original_sha,invoice.doc.receipt.original_sha);
  assert.equal((await p.call('/api/ocr/replace',a,replacement)).json.duplicate,true);assert.equal((await p.call('/api/ocr/replace',a,{...replacement,reason:'Different reason after replacement'})).status,409);
  assert.equal((await p.call('/api/ocr/review',a,invoice.payload)).status,409);
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,409);assert.deepEqual((await p.call('/api/dashboard',c)).json,old);
  const history=(await p.call('/api/ocr/history?dataset=invoices',a)).json.documents;assert.deepEqual(history.map(d=>d.document_version),[2,1]);
  assert.equal((await p.call('/api/ocr/history?dataset=invoices',c)).status,403);
  const historical=(await p.call('/api/ocr/document?dataset=invoices&digest='+invoice.doc.review_digest,a)).json;assert.equal(historical.imported.batch_id,initial.json.batch_id);assert.equal(historical.document_version,1);
  const wrong=await p.call('/api/ocr/review',a,{dataset:'invoices',digest:v2.json.review_digest,decisions:invoice.payload.decisions});assert.equal(wrong.status,422);
  for(const dataset of ['receipts','customs'] as const){const d=original.get(dataset).doc;assert.equal((await p.call('/api/ocr/replace',a,{dataset,digest:d.review_digest,reason:'Controlled corrected sample evidence'})).status,200)}
  // Test many intentionally invalid requests; start a separate valid session for the second workflow.
  assert.equal((await p.call('/api/logout',a,{})).status,200);a=await p.login('admin-a');
  for(const dataset of OCR_DATASETS)await verify(p,a,'exception',dataset,2);
  const base=counts(p,A),other=counts(p,B);
  p.db.exec("CREATE TRIGGER inject_revision_failure BEFORE INSERT ON ocr_import_publications BEGIN SELECT RAISE(ABORT,'synthetic link failure'); END");
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,500);assert.deepEqual(counts(p,A),base);assert.deepEqual(counts(p,B),other);
  assert.deepEqual((await p.call('/api/dashboard',c)).json,old);p.db.exec('DROP TRIGGER inject_revision_failure');
  const r=await p.call('/api/ocr/import',a,{as_of:date});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.documents,3);assert.equal(r.json.revised,2);assert.equal(r.json.inserted,1);assert.equal(r.json.source_mode,'amended_evidence');assert.equal(r.json.prior_publication_id,oldId);assert.notEqual(r.json.publication_id,oldId);
  const current=(await p.call('/api/dashboard',c)).json;
  const expected=['SUP-01','QC-01','FRT-01','CUS-01','FIN-02','FIN-01','AUD-01'].sort();assert.deepEqual(codes(current),expected);
  assert.equal(r.json.candidate_count,7);assert.equal(current.reports[3].outputs.landed_costs[0].accepted_qty,'965');assert.equal(current.reports[3].outputs.landed_costs[0].total_minor,'2311000');assert.ok(current.reports[3].outputs.landed_costs[0].review_reasons.includes('SOURCE_AMOUNT_DIFFERS'));
  for(const dataset of OCR_DATASETS){
   const rows=p.db.prepare('SELECT row_key,revision,body FROM canonical_rows WHERE tenant_id=? AND dataset=? ORDER BY revision,row_key').all(A,dataset);
   assert.equal(rows.length,2);
   for(const version of [1,2]){
    const expectedRow=fixtureVersionRow('exception',dataset,version),key=canonicalKey(dataset,expectedRow),revision=dataset==='customs'?1:version;
    assert.ok(rows.some(x=>x.row_key===key&&x.revision===revision&&JSON.stringify(JSON.parse(String(x.body)))===JSON.stringify(expectedRow)));
   }
  }
  const reports=(await p.call('/api/publications',c)).json.publications;assert.deepEqual(reports.map(d=>d.candidate_count),[7,9]);assert.equal(reports[0].current,true);
  const archived=(await p.call('/api/publication?id='+oldId,c)).json;assert.deepEqual(archived.reports,old.reports);assert.equal(archived.current,false);
  assert.equal((await p.call('/api/publication?id='+oldId,b)).status,404);
  const f=old.reports[0].findings.find(f=>f.rule_code==='PO-01');assert.ok(f);
  assert.equal((await p.call('/api/evidence?run_id='+old.reports[0].run_id+'&issue_id='+f.issue_id,a)).status,200);
  assert.equal((await p.call('/api/review',a,{run_id:old.reports[0].run_id,issue_id:f.issue_id,state:'reviewed'})).status,404);
  const after=counts(p,A);assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.batch_id,r.json.batch_id);assert.deepEqual(counts(p,A),after);
  assert.equal(after.ocr_import_links,6);assert.equal(after.ocr_import_publications,2);
  assert.throws(()=>p.db.exec('DELETE FROM ocr_import_publications'));assert.throws(()=>p.db.exec('UPDATE ocr_documents SET replacement_reason=replacement_reason'));
  validateFixtureStorage(p.db,false);
 }finally{await p.close()}
});
test('W19 returned original can be replaced before first import; fresh v2 becomes canonical, persists across restart and does not import rejected v1',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-w19-'));let p=await setup(false,dir);try{
  let b=await p.login('admin-b');
  const base=(await p.call('/api/ocr/prepare',b,{dataset:'invoices'})).json;
  assert.equal((await p.call('/api/ocr/replace',b,{dataset:'invoices',digest:base.review_digest,reason:'Premature replacement must fail'})).status,409);
  assert.equal((await p.call('/api/ocr/return',b,{dataset:'invoices',digest:base.review_digest,reason:'Sample was rejected on review'})).status,200);
  const r=await p.call('/api/ocr/replace',b,{dataset:'invoices',digest:base.review_digest,reason:'Generate amended invoice for review'});assert.equal(r.status,200);
  await verify(p,b,'clean','invoices',2);await verify(p,b,'clean','receipts');await verify(p,b,'clean','customs');
  const imported=await p.call('/api/ocr/import',b,{as_of:date});assert.equal(imported.status,200,JSON.stringify(imported.json));assert.equal(imported.json.source_mode,'ocr_first');assert.equal(imported.json.candidate_count,2);assert.deepEqual(codes((await p.call('/api/dashboard',b)).json),['PO-01','PO-02']);
  const invoice=p.db.prepare("SELECT body,revision FROM canonical_rows WHERE tenant_id=? AND dataset='invoices'").all(B);assert.equal(invoice.length,1);assert.equal(invoice[0].revision,1);assert.equal(JSON.parse(String(invoice[0].body)).invoiced_qty,505);
  const old=(await p.call('/api/ocr/document?dataset=invoices&digest='+base.review_digest,b)).json;assert.equal(old.status,'needs_replacement');assert.equal(old.imported,undefined);
  await p.close();p=await setup(false,dir);b=await p.login('admin-b');assert.equal((await p.call('/api/ocr/queue',b)).json.documents[0].document_version,2);assert.equal((await p.call('/api/ocr/import',b,{as_of:date})).json.duplicate,true);
  const current=(await p.call('/api/ocr/prepare',b,{dataset:'invoices'})).json;
  assert.equal((await p.call('/api/ocr/replace',b,{dataset:'invoices',digest:current.review_digest,reason:'Unsupported third version'})).status,409);
  // Only one subsequent amendment is submitted; the other imported current documents stay untouched.
  const receipt=(await p.call('/api/ocr/prepare',b,{dataset:'receipts'})).json;
  assert.equal((await p.call('/api/ocr/replace',b,{dataset:'receipts',digest:receipt.review_digest,reason:'Controlled revised receiving count'})).status,200);
  await verify(p,b,'clean','receipts',2);const before=counts(p,B);
  const amended=await p.call('/api/ocr/import',b,{as_of:date});assert.equal(amended.status,200,JSON.stringify(amended.json));assert.equal(amended.json.documents,1);assert.equal(amended.json.revised,1);assert.equal(amended.json.inserted,0);
  assert.equal(counts(p,B).source_uploads,Number(before.source_uploads)+1);
  const updated=(await p.call('/api/dashboard',b)).json;assert.deepEqual(codes(updated),['AUD-01','PO-01','PO-02','QC-01','WH-01']);assert.equal(amended.json.candidate_count,5);
  assert.equal(updated.reports[3].outputs.landed_costs[0].accepted_qty,'498');
  assert.deepEqual((await p.call('/api/publications',b)).json.publications.map(d=>d.candidate_count),[5,2]);
  validateFixtureStorage(p.db,false);
 }finally{if(p.server.listening)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W19 migrates v8 review journal without losing original scan, approval or hash',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-w19-v8-')),file=join(dir,'portal.sqlite');let old=new DatabaseSync(file);
 try{
  old.exec('PRAGMA foreign_keys=ON');
  for(const [i,name] of ['0001_foundation','0002_ingestion','0003_mapping','0004_reconciliation','0005_cost_audit','0006_portal_reviews','0007_portal_publication','0008_ocr_intake'].entries()){old.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));old.exec('PRAGMA user_version='+(i+1))}
  loadFixtures(old,false);old.exec("INSERT INTO users(id,enabled) VALUES('PORTAL_ADMIN_A',1),('PORTAL_ADMIN_B',1); INSERT INTO memberships(tenant_id,user_id,role,enabled) VALUES('TENANT-DEMO-A','PORTAL_ADMIN_A','customer_admin',1),('TENANT-DEMO-B','PORTAL_ADMIN_B','customer_admin',1); INSERT INTO portal_fixture_instance VALUES(1,1)");
  const preview=prepareScan(makeFixtureScan('exception','invoices')),image=getScanImage(preview),approval=approveScan(preview,preview.review_digest,A,'ALICE',fixtureReviewerDecisions('exception',preview));
  old.prepare('INSERT INTO ocr_documents VALUES(?,?,?,?,?,?,?,?)').run(A,'invoices',preview.review_digest,preview.source.bytes,image,JSON.stringify(preview.receipt),'PORTAL_ADMIN_A',0);
  old.prepare("INSERT INTO ocr_review_events(tenant_id,dataset,review_digest,actor_id,created_ms,state,request_hash,approval_json,approval_digest,derived_bytes) VALUES(?,?,?,?,?,'verified_sample',?,?,?,?)").run(A,'invoices',preview.review_digest,'PORTAL_ADMIN_A',0,hash(JSON.stringify(approval.approval.decisions)),JSON.stringify(approval.approval),approval.approval_digest,approval.derived);
  old.close();chmodSync(file,0o600);const upgraded=openFixtureDatabase(dir);try{
   assert.equal(upgraded.prepare('PRAGMA user_version').get()?.user_version,15);
   const row=upgraded.prepare('SELECT d.*,e.approval_digest FROM ocr_documents d JOIN ocr_review_events e USING(tenant_id,dataset,review_digest)').get()!;
   assert.equal(row.document_version,1);assert.equal(row.review_digest,preview.review_digest);assert.equal(row.approval_digest,approval.approval_digest);assert.ok(Buffer.from(row.original_bytes as Uint8Array).equals(preview.source.bytes));assert.deepEqual(upgraded.prepare('PRAGMA foreign_key_check').all(),[]);
  }finally{upgraded.close()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});
