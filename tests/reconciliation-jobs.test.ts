import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',adminA='PORTAL_ADMIN_A',adminB='PORTAL_ADMIN_B',date='2026-12-23';
const START=Date.parse('2026-12-24T04:30:00Z'); // Toronto: Dec 23, 23:30
const payload=(now:number,mode='dry_run',as_of=date,due_ms=now)=>({request_id:randomUUID(),mode,as_of,due_ms});
async function setup(preload=true,dir?:string,clock:{now:number}={now:START},scheduler=false){
 const p=createPortal(preload,dir,{jobClock:()=>clock.now,...(scheduler?{scheduler:true,pollMs:50}:{})});
 await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown,origin=base){const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 return {...p,clock,call,login,queue:(c:string,b:unknown)=>call('/api/jobs/enqueue',c,b),tick:(c:string)=>call('/api/jobs/tick',c,{}),list:async(c:string)=>(await call('/api/jobs',c)).json};
}
type Portal=Awaited<ReturnType<typeof setup>>;
const tally=(p:Portal,t:string)=>Object.fromEntries(['reconciliation_runs','reconciliation_findings','portal_publications','exception_publications','exception_events','exception_notifications','review_exports','audit_events','canonical_rows'].map(x=>[x,p.db.prepare('SELECT count(*) n FROM '+x+' WHERE tenant_id=?').get(t)?.n]));
test('W22 own-tenant idempotent scheduled-once request; dry run rolls back actual report, queue and audit writes',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),c=await p.login('customer-a');
  assert.equal((await p.call('/api/jobs')).status,401);assert.equal((await p.call('/api/jobs',c)).status,403);assert.equal((await p.call('/api/jobs?tenant_id='+B,a)).status,400);
  const req=payload(p.clock.now,'dry_run','2026-12-24',p.clock.now+60000),before=tally(p,A),other=tally(p,B);
  assert.equal((await p.queue(c,req)).status,403);assert.equal((await p.call('/api/jobs/enqueue',a,req,'https://example.invalid')).status,403);
  const r=await p.queue(a,req);assert.equal(r.status,200);assert.equal(r.json.state,'queued');
  assert.equal((await p.queue(a,req)).json.duplicate,true);assert.equal((await p.queue(a,{...req,mode:'publish_sample'})).status,409);
  assert.equal((await p.queue(a,{...req,tenant_id:B})).status,400);
  assert.equal((await p.call('/api/jobs/history?id='+r.json.id,b)).status,404);
  assert.equal((await p.call('/api/jobs/cancel',b,{job_id:r.json.id,expected_version:r.json.version})).status,404);
  assert.equal((await p.tick(a)).json.processed,null);p.clock.now+=60000;
  const done=(await p.tick(a)).json.processed;assert.equal(done.state,'succeeded');assert.equal(done.candidate_count,9);assert.equal(done.publication_id,null);assert.equal(done.attempt,1);
  assert.deepEqual(tally(p,A),before);assert.deepEqual(tally(p,B),other);
  assert.deepEqual((await p.call('/api/jobs/history?id='+done.id,a)).json.events.map(e=>e.state),['queued','running','succeeded']);
  assert.equal((await p.tick(a)).json.processed,null);assert.equal((await p.list(b)).jobs.length,0);
  const clean=(await p.queue(b,payload(p.clock.now,'dry_run','2026-12-24'))).json;assert.equal((await p.tick(b)).json.processed.candidate_count,0);
  assert.equal((await p.call('/api/jobs/cancel',a,{job_id:done.id,expected_version:done.version})).status,409);
  assert.equal((await p.list(b)).jobs[0].id,clean.id);
 }finally{await p.close()}
});
test('W22 publish mode atomically runs all ten layers and exception sync; older date cannot overwrite newer publication',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),before=tally(p,A);
  const j=(await p.queue(a,payload(p.clock.now,'publish_sample','2026-12-24'))).json;
  const r=(await p.tick(a)).json.processed;assert.equal(r.id,j.id);assert.equal(r.state,'succeeded');assert.equal(r.candidate_count,9);assert.ok(r.publication_id);
  const after=tally(p,A);assert.equal(Number(after.portal_publications)-Number(before.portal_publications),1);assert.equal(Number(after.reconciliation_runs)-Number(before.reconciliation_runs),4);assert.equal(Number(after.exception_events)-Number(before.exception_events),9);assert.equal(after.review_exports,before.review_exports);assert.equal(after.canonical_rows,before.canonical_rows);
  const report=(await p.call('/api/dashboard',c)).json;assert.equal(report.as_of,'2026-12-24');assert.equal(report.reports.length,4);assert.equal(report.reports[3].outputs.layer_summary.length,10);
  await p.queue(a,payload(p.clock.now,'publish_sample','2026-12-24'));const reused=(await p.tick(a)).json.processed;assert.equal(reused.state,'succeeded');assert.equal(reused.publication_id,r.publication_id);assert.equal(tally(p,A).portal_publications,after.portal_publications);
  await p.queue(a,payload(p.clock.now,'publish_sample',date));const old=(await p.tick(a)).json.processed;assert.equal(old.state,'failed');assert.equal(old.error_code,'STALE_REPORT_DATE');assert.equal((await p.call('/api/dashboard',c)).json.as_of,'2026-12-24');
  validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W22 transient processing failure rolls back rules and publication, backoff, expedite/cancel and bounded retries',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),before=tally(p,A),j=(await p.queue(a,payload(p.clock.now,'publish_sample','2026-12-24'))).json;
  p.db.exec("CREATE TRIGGER inject_job_publication_failure BEFORE INSERT ON portal_publications BEGIN SELECT RAISE(ABORT,'sample failure'); END");
  const f=(await p.tick(a)).json.processed;assert.equal(f.state,'retry_wait');assert.equal(f.error_code,'PROCESSING_ERROR');assert.equal(f.available_ms,p.clock.now+60000);assert.deepEqual(tally(p,A),before);
  assert.equal((await p.tick(a)).json.processed,null);
  assert.equal((await p.call('/api/jobs/retry',a,{job_id:j.id,expected_version:j.version})).status,409);
  const retry=(await p.call('/api/jobs/retry',a,{job_id:j.id,expected_version:f.version})).json;assert.equal(retry.available_ms,p.clock.now);
  const f2=(await p.tick(a)).json.processed;assert.equal(f2.attempt,2);assert.equal(f2.available_ms,p.clock.now+300000);assert.deepEqual(tally(p,A),before);
  p.clock.now+=300000;const f3=(await p.tick(a)).json.processed;assert.equal(f3.attempt,3);assert.equal(f3.state,'failed');assert.deepEqual(tally(p,A),before);
  assert.equal((await p.call('/api/jobs/retry',a,{job_id:j.id,expected_version:f3.version})).status,409);
  p.db.exec('DROP TRIGGER inject_job_publication_failure');
  const j2=(await p.queue(a,payload(p.clock.now,'publish_sample','2026-12-24'))).json;assert.equal((await p.tick(a)).json.processed.state,'succeeded');
  const cancel=(await p.queue(a,payload(p.clock.now,'dry_run',date,p.clock.now+60000))).json;
  assert.equal((await p.call('/api/jobs/cancel',a,{job_id:cancel.id,expected_version:cancel.version})).json.state,'cancelled');p.clock.now+=60000;assert.equal((await p.tick(a)).json.processed,null);assert.notEqual(j.id,j2.id);
  validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W22 enabled schedule coalesces missed elapsed slots, derives Toronto date, deduplicates and pauses without deleting prior work',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),s={expected_version:0,enabled:true,mode:'dry_run',interval_minutes:60,first_due_ms:p.clock.now};
  assert.equal((await p.call('/api/jobs/schedule',a,{...s,interval_minutes:1})).status,400);
  assert.equal((await p.call('/api/jobs/schedule',a,s)).json.version,1);
  assert.equal((await p.call('/api/jobs/schedule',a,s)).status,409);
  const first=(await p.tick(a)).json;assert.equal(first.processed.as_of,'2026-12-23');assert.equal(first.processed.schedule_version,1);assert.equal(first.processed.skipped_slots,0);
  assert.equal((await p.tick(a)).json.materialized_job_id,null);assert.equal((await p.tick(b)).json.processed,null);
  p.clock.now+=3*3600000+1000;const second=(await p.tick(a)).json;
  assert.equal(second.processed.as_of,'2026-12-24');assert.equal(second.processed.skipped_slots,2);assert.notEqual(first.materialized_job_id,second.materialized_job_id);
  assert.equal((await p.tick(a)).json.materialized_job_id,null);
  const paused=(await p.call('/api/jobs/schedule',a,{...s,expected_version:1,enabled:false,first_due_ms:p.clock.now})).json;assert.equal(paused.enabled,false);assert.equal(paused.version,2);
  p.clock.now+=3600000;assert.equal((await p.tick(a)).json.materialized_job_id,null);
  assert.equal((await p.list(a)).jobs.length,2);assert.equal((await p.list(b)).schedule.enabled,false);
  validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W22 pins canonical source revisions; missing inputs and new promoted data fail closed, no source writes by queue',async()=>{
 const p=await setup(false);try{
  const a=await p.login('admin-a');
  await p.queue(a,payload(p.clock.now,'dry_run'));const noData=(await p.tick(a)).json.processed;assert.equal(noData.state,'failed');assert.equal(noData.error_code,'SOURCE_NOT_READY');
  const waiting=(await p.queue(a,payload(p.clock.now,'publish_sample',date,p.clock.now+60000))).json;
  assert.equal((await p.call('/api/stage',a,{})).status,200);assert.equal((await p.call('/api/promote',a,{})).status,200);
  const before=tally(p,A);p.clock.now+=60000;
  const stale=(await p.tick(a)).json.processed;assert.equal(stale.id,waiting.id);assert.equal(stale.state,'failed');assert.equal(stale.error_code,'STALE_SOURCE_SNAPSHOT');assert.deepEqual(tally(p,A),before);
  await p.queue(a,payload(p.clock.now,'publish_sample'));assert.equal((await p.tick(a)).json.processed.candidate_count,9);
  validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W22 expired running lease recovered after restart and backup; stale worker cannot commit; job journal tamper rejected',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-jobs-')),clock={now:START};let p:Portal|undefined;
 try{
  p=await setup(true,join(dir,'store'),clock);const a=await p.login('admin-a'),j=(await p.queue(a,payload(clock.now,'publish_sample','2026-12-24'))).json;
  const claim=p.jobs.claim(A,adminA)!;assert.ok(claim);assert.equal(p.jobs.claim(A,adminA),null);validateFixtureStorage(p.db);
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;restoreFixtureDatabase(join(dir,'backup'),join(dir,'restore'));
  p=await setup(true,join(dir,'restore'),clock);assert.equal((await p.call('/api/jobs',a)).status,401);const a2=await p.login('admin-a');
  assert.equal((await p.list(a2)).jobs[0].state,'running');assert.equal((await p.tick(a2)).json.processed,null);
  clock.now+=120001;assert.equal((await p.tick(a2)).json.processed,null);const recovered=(await p.list(a2)).jobs[0];assert.equal(recovered.state,'retry_wait');assert.equal(recovered.error_code,'LEASE_EXPIRED');
  assert.equal(p.jobs.execute(A,adminA,claim).state,'retry_wait');
  clock.now=recovered.available_ms;const r=(await p.tick(a2)).json.processed;assert.equal(r.id,j.id);assert.equal(r.attempt,2);assert.equal(r.state,'succeeded');
  assert.throws(()=>p.db.exec('UPDATE reconcile_jobs SET source_sha=printf(\'%064d\',0)'),/append only/);validateFixtureStorage(p.db);
  p.db.exec("DROP TRIGGER reconcile_jobs_no_update; UPDATE reconcile_jobs SET source_sha=printf('%064d',0)");assert.throws(()=>validateFixtureStorage(p!.db),/JOB_SNAPSHOT_INTEGRITY/);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W22 explicit persistent worker automatically polls opted-in schedule; v11 migration does not enable schedule',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-job-auto-')),clock={now:START};let p:Portal|undefined;
 try{
  assert.throws(()=>createPortal(true,undefined,{scheduler:true}),/requires persistent/);
  p=await setup(true,join(dir,'store'),clock);
  p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; DROP TABLE evidence_request_events; DROP TABLE evidence_requests; DROP TABLE onboarding_events; DROP TABLE reconcile_job_events; DROP TABLE reconcile_jobs; DROP TABLE reconcile_job_schedules; PRAGMA user_version=11');
  await p.close();p=undefined;
  p=await setup(true,join(dir,'store'),clock,true);const a=await p.login('admin-a'),b=await p.login('admin-b');
  assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);assert.equal((await p.list(a)).automatic_worker,true);assert.equal((await p.list(a)).schedule.enabled,false);
  assert.equal((await p.call('/api/jobs/schedule',a,{expected_version:0,enabled:true,mode:'dry_run',interval_minutes:60,first_due_ms:clock.now})).status,200);
  const deadline=Date.now()+4000;let q;do{await new Promise(r=>setTimeout(r,75));q=await p.list(a)}while(q.jobs[0]?.state!=='succeeded'&&Date.now()<deadline);
  assert.equal(q.jobs[0].state,'succeeded');assert.equal(q.jobs[0].candidate_count,9);assert.equal((await p.list(b)).jobs.length,0);assert.equal(p.db.prepare('SELECT count(*) n FROM review_exports').get()?.n,0);
  validateFixtureStorage(p.db);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});

test('W22 real queue bound preserves 25 active jobs and rejects an invalid over-cap store',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),ids:number[]=[];
  for(let i=0;i<25;i++)ids.push(p.jobs.enqueue(A,adminA,payload(p.clock.now,'dry_run',date,p.clock.now+60000)).id);
  const limit=await p.queue(a,payload(p.clock.now,'dry_run',date,p.clock.now+60000));
  assert.equal(limit.status,409);assert.equal(limit.json.error,'JOB_QUEUE_LIMIT');
  const q=await p.list(a);assert.equal(q.pending,25);assert.equal(q.jobs.length,25);
  assert.deepEqual(q.jobs.map((j:any)=>j.id),ids.slice().reverse());
  assert.equal((await p.queue(b,payload(p.clock.now,'dry_run',date,p.clock.now+60000))).status,200);
  assert.equal((await p.list(b)).pending,1);validateFixtureStorage(p.db);
  // Deliberately forge a structurally valid extra local fixture job to prove admission cannot silently truncate an invalid store.
  const template=ids[0],extra=Number(p.db.prepare('INSERT INTO reconcile_jobs(tenant_id,request_key,mode,as_of,due_ms,source_refs_json,source_sha,schedule_version,skipped_slots,created_by,created_ms) SELECT tenant_id,?,mode,as_of,due_ms,source_refs_json,source_sha,schedule_version,skipped_slots,created_by,created_ms FROM reconcile_jobs WHERE tenant_id=? AND id=?').run(randomUUID(),A,template).lastInsertRowid);
  p.db.prepare("INSERT INTO reconcile_job_events(tenant_id,job_id,version,state,attempt,created_ms,available_ms) VALUES(?,?,1,'queued',0,?,?)").run(A,extra,p.clock.now,p.clock.now+60000);
  assert.throws(()=>validateFixtureStorage(p.db),/JOB_QUEUE_LIMIT_INTEGRITY/);
  assert.equal((await p.call('/api/jobs',a)).json.error,'JOB_QUEUE_LIMIT_INTEGRITY');
 }finally{await p.close()}
});
