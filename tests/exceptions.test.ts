import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
import {draftReminders} from '../src/exceptions.ts';
import {OCR_DATASETS,makeFixtureScan,prepareScan,fixtureReviewerDecisions} from '../src/ocr-import.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',date='2026-12-23';
async function setup(preload=true,dir?:string){
 const p=createPortal(preload,dir);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown,origin=base){const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 return {...p,call,login,queue:async(c:string)=>(await call('/api/exceptions',c)).json};
}
type Portal=Awaited<ReturnType<typeof setup>>;
const change=(t:any,extra:object)=>({issue_id:t.issue_id,expected_version:t.version,...extra});
const tally=(p:Portal,t:string)=>['portal_publications','exception_publications','exception_events','exception_notifications','exception_notification_acks','canonical_rows','ocr_import_links'].map(x=>p.db.prepare('SELECT count(*) n FROM '+x+' WHERE tenant_id=?').get(t)?.n);
test('W20 published candidates open one task each; customer read-only, private admin fields and tenant scoping',async()=>{
 const p=await setup();try{
  assert.equal((await p.call('/api/exceptions')).status,401);
  const a=await p.login('admin-a'),b=await p.login('admin-b'),c=await p.login('customer-a'),d=await p.login('customer-b');
  const q=await p.queue(a),clean=await p.queue(b),customer=await p.queue(c);
  assert.equal(q.tasks.length,9);assert.equal(q.notifications.length,9);assert.equal(clean.tasks.length,0);assert.equal(clean.notifications.length,0);assert.equal((await p.queue(d)).tasks.length,0);
  assert.ok(q.tasks.every(t=>t.state==='open'&&t.version===1&&Object.hasOwn(q.reviewers,t.reviewer_id)&&!t.overdue));
  assert.ok(q.notifications.every(n=>n.delivery_state==='local_draft'&&n.kind==='assignment'));
  assert.deepEqual(Object.keys(customer).sort(),['fixture_only','tasks']);assert.equal(customer.tasks.length,9);
  assert.deepEqual(Object.keys(customer.tasks[0]).sort(),['issue_id','layer','severity','state','title']);
  const t=q.tasks[0],payload=change(t,{state:'in_review'});
  assert.equal((await p.call('/api/exceptions/state',c,payload)).status,403);assert.equal((await p.call('/api/exceptions/state',b,payload)).status,404);
  assert.equal((await p.call('/api/exceptions/state',a,payload,'https://example.invalid')).status,403);
  assert.equal((await p.call('/api/exceptions/history?issue_id='+t.issue_id,c)).status,403);assert.equal((await p.call('/api/exceptions/history?issue_id='+t.issue_id,b)).status,404);
  const count=tally(p,A);assert.equal((await p.call('/api/reconcile',a,{as_of:date})).status,200);assert.deepEqual(tally(p,A),count);
  assert.equal((await p.call('/api/exceptions/ack',b,{notification_id:q.notifications[0].id})).status,404);
 }finally{await p.close()}
});
test('W20 versioned state transitions, reassignment, acknowledgments and deduplicated overdue drafts',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),q=await p.queue(a),t=q.tasks[0],id=t.issue_id;
  const state=async(version:number,state:string)=>p.call('/api/exceptions/state',a,{issue_id:id,expected_version:version,state});
  assert.equal((await state(1,'reviewed')).status,409);
  assert.equal((await p.call('/api/exceptions/assign',a,change(t,{reviewer_id:'unknown'}))).status,400);
  const owner=t.reviewer_id==='finance'?'audit':'finance';
  assert.equal((await p.call('/api/exceptions/assign',a,change(t,{reviewer_id:owner}))).json.version,2);
  assert.equal((await state(1,'in_review')).status,409);
  assert.equal((await state(2,'in_review')).json.version,3);
  assert.equal((await state(3,'needs_evidence')).json.version,4);
  assert.equal((await state(4,'needs_evidence')).json.duplicate,true);
  assert.equal((await state(4,'reviewed')).status,409);
  assert.equal((await state(4,'in_review')).json.version,5);
  assert.equal((await state(5,'reviewed')).json.version,6);
  let current=await p.queue(a);assert.equal(current.tasks.find(x=>x.issue_id===id).state,'reviewed');
  assert.equal(current.notifications.length,11);assert.equal((await p.call('/api/dashboard',a)).json.reports.reduce((n,r)=>n+r.finding_count,0),9);
  const draft=current.notifications.find(n=>n.kind==='needs_evidence');assert.equal(draft.reviewer_id,owner);
  assert.equal((await p.call('/api/exceptions/ack',a,{notification_id:draft.id})).json.acknowledged,true);
  assert.equal((await p.call('/api/exceptions/ack',a,{notification_id:draft.id})).json.duplicate,true);
  const future=Date.now()+4*86400000;assert.equal(draftReminders(p.db,A,'PORTAL_ADMIN_A',future).created,8);assert.equal(draftReminders(p.db,A,'PORTAL_ADMIN_A',future).created,0);
  assert.equal((await state(6,'in_review')).json.version,7);
  assert.equal(draftReminders(p.db,A,'PORTAL_ADMIN_A',future).created,1);
  const h=(await p.call('/api/exceptions/history?issue_id='+id,a)).json.events;assert.deepEqual(h.map(e=>e.version),[7,6,5,4,3,2,1]);assert.equal(h[0].reviewer_id,owner);
  assert.throws(()=>p.db.prepare('UPDATE exception_events SET state=? WHERE tenant_id=? AND issue_id=?').run('reviewed',A,id),/append only/);
  assert.throws(()=>p.db.prepare('DELETE FROM exception_notifications WHERE tenant_id=?').run(A),/append only/);
 }finally{await p.close()}
});
test('W20 amendments remove candidates without resolution claims and reopen changed evidence; publication rollback includes entire queue',async()=>{
 const p=await setup(false);try{
  let a=await p.login('admin-a');
  async function verify(dataset:typeof OCR_DATASETS[number],version=1){
   const d=await p.call('/api/ocr/prepare',a,{dataset});assert.equal(d.status,200);
   const preview=prepareScan(makeFixtureScan('exception',dataset,undefined,version));const r=await p.call('/api/ocr/review',a,{dataset,digest:d.json.review_digest,decisions:fixtureReviewerDecisions('exception',preview,version)});assert.equal(r.status,200);return d.json.review_digest;
  }
  const digests=new Map();for(const ds of OCR_DATASETS)digests.set(ds,await verify(ds));
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.candidate_count,9);
  const old=await p.queue(a);const original=(await p.call('/api/dashboard',a)).json;
  const po=original.reports.flatMap(r=>r.findings).find(f=>f.rule_code==='PO-01'),poTask=old.tasks.find(t=>t.issue_id===po.issue_id);
  assert.equal((await p.call('/api/exceptions/state',a,change(poTask,{state:'in_review'}))).status,200);
  for(const ds of OCR_DATASETS){assert.equal((await p.call('/api/ocr/replace',a,{dataset:ds,digest:digests.get(ds),reason:'Controlled sample amendment'})).status,200);await verify(ds,2)}
  // Re-login to reset the local action limit.
  await p.call('/api/logout',a,{});a=await p.login('admin-a');
  const previous=await p.queue(a),before=tally(p,A);
  p.db.exec("CREATE TRIGGER inject_exception_failure BEFORE INSERT ON exception_events BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).status,500);assert.deepEqual(tally(p,A),before);assert.deepEqual(await p.queue(a),previous);
  p.db.exec('DROP TRIGGER inject_exception_failure');
  const r=await p.call('/api/ocr/import',a,{as_of:date});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.candidate_count,7);
  const q=await p.queue(a),active=q.tasks.filter(t=>t.state!=='not_in_current_report');
  assert.equal(active.length,7);const gone=q.tasks.find(t=>t.issue_id===poTask.issue_id);assert.equal(gone.state,'not_in_current_report');
  assert.equal((await p.call('/api/exceptions/state',a,change(gone,{state:'in_review'}))).status,409);
  const events=p.db.prepare('SELECT event_kind,count(*) n FROM exception_events WHERE tenant_id=? GROUP BY event_kind').all(A);
  assert.ok(events.some(e=>e.event_kind==='absent'));assert.ok(events.some(e=>e.event_kind==='evidence_changed'));assert.ok(events.some(e=>e.event_kind==='relinked'));
  const after=tally(p,A);assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.duplicate,true);assert.deepEqual(tally(p,A),after);
  assert.equal(tally(p,B).reduce((n,x)=>n+Number(x),0),0);
 }finally{await p.close()}
});
test('W20 persistent restart and backup preserve tasks, draft acknowledgments and avoid re-enqueue',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-exception-'));let p:Portal|undefined;
 try{
  p=await setup(true,join(dir,'store'));let a=await p.login('admin-a');const original=await p.queue(a),t=original.tasks[0];
  assert.equal((await p.call('/api/exceptions/state',a,change(t,{state:'in_review'}))).status,200);
  assert.equal((await p.call('/api/exceptions/ack',a,{notification_id:original.notifications[0].id})).status,200);
  const expected=await p.queue(a);validateFixtureStorage(p.db);
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;
  restoreFixtureDatabase(join(dir,'backup'),join(dir,'restore'));
  p=await setup(true,join(dir,'restore'));assert.equal((await p.call('/api/exceptions',a)).status,401);a=await p.login('admin-a');assert.deepEqual(await p.queue(a),expected);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W20 backfills only latest historical v9 publication on upgrade and checks evidence digest',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-exception-upgrade-'));let p:Portal|undefined;
 try{
  p=await setup(true,dir);const a=await p.login('admin-a');assert.equal((await p.call('/api/reconcile',a,{as_of:'2026-12-24'})).status,200);
  p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; DROP TABLE evidence_request_events; DROP TABLE evidence_requests; DROP TABLE onboarding_events; DROP TABLE reconcile_job_events; DROP TABLE reconcile_jobs; DROP TABLE reconcile_job_schedules; DROP TABLE review_export_receipts; DROP TABLE review_exports; DROP TABLE exception_notification_acks; DROP TABLE exception_notifications; DROP TABLE exception_events; DROP TABLE exception_publications; PRAGMA user_version=9');
  await p.close();p=undefined;
  p=await setup(true,dir);const cookie=await p.login('admin-a'),q=await p.queue(cookie);
  assert.equal(q.tasks.length,9);assert.equal(q.notifications.length,9);assert.ok(q.tasks.every(t=>t.version===1));assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);
  assert.equal(p.db.prepare('SELECT count(*) n FROM exception_publications WHERE tenant_id=?').get(A)?.n,1);
  validateFixtureStorage(p.db);
  p.db.exec("DROP TRIGGER exception_events_no_update; UPDATE exception_events SET finding_sha=printf('%064d',0)");assert.throws(()=>validateFixtureStorage(p!.db),/Invalid exception evidence digest/);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W20 unchanged findings carry review state, changed findings reopen; absent and reappearing findings retain timeline',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),q=await p.queue(a),report=(await p.call('/api/dashboard',a)).json;
  const fs=report.reports.flatMap(r=>r.findings),sup=q.tasks.find(t=>t.issue_id===fs.find(f=>f.rule_code==='SUP-01').issue_id),po=q.tasks.find(t=>t.issue_id===fs.find(f=>f.rule_code==='PO-01').issue_id);
  for(const t of [sup,po]){
   assert.equal((await p.call('/api/exceptions/state',a,change(t,{state:'in_review'}))).status,200);
   assert.equal((await p.call('/api/exceptions/state',a,{issue_id:t.issue_id,expected_version:t.version+1,state:'reviewed'})).status,200);
  }
  assert.equal((await p.call('/api/reconcile',a,{as_of:'2026-12-24'})).status,200);
  const after=await p.queue(a);
  assert.equal(after.tasks.find(t=>t.issue_id===sup.issue_id).state,'open');assert.equal(after.tasks.find(t=>t.issue_id===po.issue_id).state,'reviewed');
  assert.equal(after.tasks.find(t=>t.issue_id===po.issue_id).due_ms,po.due_ms);
  assert.equal((await p.call('/api/reconcile',b,{as_of:'2028-01-01'})).status,200);
  const expired=(await p.queue(b)).tasks.find(t=>t.layer==='suppliers');assert.ok(expired);assert.equal(expired.state,'open');
  assert.equal((await p.call('/api/reconcile',b,{as_of:date})).status,200);
  assert.equal((await p.queue(b)).tasks.find(t=>t.issue_id===expired.issue_id).state,'not_in_current_report');
  assert.equal((await p.call('/api/reconcile',b,{as_of:'2028-01-01'})).status,200);
  const reappeared=(await p.queue(b)).tasks.find(t=>t.issue_id===expired.issue_id);assert.equal(reappeared.state,'open');assert.equal(reappeared.version,3);
  assert.deepEqual((await p.call('/api/exceptions/history?issue_id='+expired.issue_id,b)).json.events.map(e=>e.event_kind),['reappeared','absent','opened']);
 }finally{await p.close()}
});
