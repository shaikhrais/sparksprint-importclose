import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',actor='PORTAL_ADMIN_A',D='2026-12-23';
test('controlled one-time jobs bind current approval, survive restart, deny stale renewal/revocation/expiry, and roll back mid-run expiry',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-controlled-jobs-')),store=join(dir,'portal'),clock={now:Date.parse('2026-12-23T18:00:00Z')};
 let p:ReturnType<typeof createPortal>|undefined,trip=0,expiry=0;
 const consentClock=()=>trip>0&&--trip===0?expiry:clock.now;
 async function start(){
  p=createPortal(false,store,{controlled:true,jobClock:()=>clock.now,onboardingClock:consentClock});
  await new Promise<void>(r=>p!.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
  const call=async(path:string,cookie='',body?:unknown)=>{
   const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
   const r=await fetch(base+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const login=async(persona:string)=>{const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!};return {call,login};
 }
 const scoped=(q:any)=>({expected_version:q.version,scope_sha256:q.scope_sha256});
 try{
  let {call,login}=await start();await p!.close();p=undefined;
  // Prior controlled v16 databases contained no scoped jobs: migration retains their mode marker.
  let migrate=createPortal(false,store,{controlled:true});migrate.db.exec('DROP TABLE controlled_job_scopes; PRAGMA user_version=16');migrate.db.close();
  ({call,login}=await start());assert.equal(p!.db.prepare('PRAGMA user_version').get()?.user_version,17);
  let a=await login('admin-a'),c=await login('customer-a'),b=await login('admin-b');
  const n=(table:string,t=A)=>Number(p!.db.prepare('SELECT count(*) n FROM '+table+' WHERE tenant_id=?').get(t)?.n);
  const payload=(mode='dry_run',due=clock.now,as_of=D)=>({request_id:randomUUID(),mode,as_of,due_ms:due});
  const enqueue=(x=payload(),cookie=a)=>call('/api/jobs/enqueue',cookie,x);
  const tick=(cookie=a)=>call('/api/jobs/tick',cookie,{});
  const approve=async(version:number)=>{
   let q=await call('/api/onboarding/propose',a,{expected_version:version});assert.equal(q.status,200);
   q=await call('/api/onboarding/authorize',c,{...scoped(q.json),confirm:true});assert.equal(q.status,200);
   q=await call('/api/onboarding/accept',a,{...scoped(q.json),confirm:true});assert.equal(q.status,200);
   q=await call('/api/onboarding/intake',a,scoped(q.json));assert.equal(q.status,200,JSON.stringify(q.json));return q.json
  };
  assert.equal((await enqueue()).status,409);assert.equal((await enqueue(payload(),c)).status,403);
  let scope=await approve(0);assert.equal((await enqueue()).status,409); // promotion required
  assert.equal((await call('/api/promote',a,{})).status,200);
  assert.equal((await enqueue(payload('dry_run',scope.expires_ms))).status,409);
  assert.equal((await enqueue(payload(),b)).status,409);
  assert.equal((await call('/api/jobs/schedule',a,{expected_version:0,enabled:true,mode:'dry_run',interval_minutes:60,first_due_ms:clock.now})).status,409);
  const dry=payload(),q=await enqueue(dry);assert.equal(q.status,200,JSON.stringify(q.json));assert.equal(q.json.scope_version,scope.version);assert.equal(q.json.scope_expires_ms,scope.expires_ms);assert.match(q.json.scope_fingerprint,/^[a-f0-9]{64}$/);
  const d=await enqueue(dry);assert.equal(d.json.duplicate,true);assert.equal(d.json.id,q.json.id);
  assert.equal((await call('/api/jobs/history?id='+q.json.id,b)).status,404);
  const dryResult=(await tick()).json.processed;assert.equal(dryResult.state,'succeeded');assert.equal(dryResult.publication_id,null);assert.equal(n('portal_publications'),0);assert.equal(n('reconcile_jobs',B),0);
  const future=await enqueue(payload('publish_sample',clock.now+60000));assert.equal(future.status,200);assert.equal((await tick()).json.processed,null);
  await backupFixtureDatabase(p!.db,join(dir,'backup'));await p!.close();p=undefined;
  restoreFixtureDatabase(join(dir,'backup'),join(dir,'restore'));
  const copy=createPortal(false,join(dir,'restore'),{controlled:true,jobClock:()=>clock.now,onboardingClock:()=>clock.now});try{assert.equal(copy.jobs.list(A,actor).jobs[0].scope_fingerprint,future.json.scope_fingerprint);copy.db.exec("DROP TRIGGER controlled_job_scope_no_update; UPDATE controlled_job_scopes SET fingerprint=printf('%064d',0)");assert.throws(()=>validateFixtureStorage(copy.db),/CONTROLLED_JOB_SCOPE_INTEGRITY/)}finally{copy.db.close()}
  ({call,login}=await start());a=await login('admin-a');c=await login('customer-a');b=await login('admin-b');
  clock.now+=60000;const pub=(await tick()).json.processed;assert.equal(pub.state,'succeeded');assert.ok(pub.publication_id);assert.equal(pub.scope_fingerprint,future.json.scope_fingerprint);assert.equal(n('portal_publications'),1);
  // A delayed job must remain visible even after over 50 newer terminal jobs fill the history.
  const oldPending=await enqueue(payload('dry_run',clock.now+1800000));
  assert.equal(oldPending.status,200);
  for(let i=0;i<52;i++){
   // Exercise the real job service against SQLite, not raw row inserts or bypassed guards.
   const newer=p!.jobs.enqueue(A,actor,payload('dry_run',clock.now+600000));
   assert.equal(p!.jobs.control(A,actor,newer.id,newer.version,'cancel').state,'cancelled');
  }
  const window=await call('/api/jobs',a);
  assert.equal(window.status,200);assert.equal(window.json.pending,1);assert.equal(window.json.jobs.length,50);
  assert.equal(window.json.jobs[0].id,oldPending.json.id);assert.equal(window.json.jobs[0].state,'queued');
  assert.ok(window.json.jobs.slice(1).every((j:any)=>j.state==='cancelled'));
  const cursor=window.json.older_finished_before_id;assert.ok(Number.isSafeInteger(cursor));
  const older=await call('/api/jobs/older?before_id='+cursor,a);
  assert.equal(older.status,200);assert.equal(older.json.pending,1);assert.equal(older.json.jobs[0].id,oldPending.json.id);
  assert.equal(older.json.older_finished_before_id,null);
  const firstIds=window.json.jobs.slice(1).map((j:any)=>j.id),olderIds=older.json.jobs.slice(1).map((j:any)=>j.id);
  assert.ok(olderIds.every((id:number)=>id<cursor&&!firstIds.includes(id)));
  assert.equal(new Set([...firstIds,...olderIds]).size,54); // 52 cancellations + two succeeded reports/dry runs
  assert.ok(older.json.jobs.some((j:any)=>j.id===q.json.id&&j.state==='succeeded'));
  assert.equal((await call('/api/jobs/history?id='+q.json.id,a)).json.events.at(-1).state,'succeeded');
  assert.equal((await call('/api/jobs/older?before_id='+cursor,c)).status,403);
  assert.equal((await call('/api/jobs/older?before_id='+cursor,b)).json.jobs.length,0);
  assert.equal((await call('/api/jobs/older?before_id=0',a)).status,400);
  assert.equal((await call('/api/jobs/older?before_id=1&before_id=2',a)).status,400);
  assert.equal((await call('/api/jobs/older?before_id='+cursor+'&tenant_id='+B,a)).status,400);
  assert.equal((await call('/api/jobs',b)).json.jobs.length,0);
  assert.equal((await call('/api/jobs/cancel',b,{job_id:oldPending.json.id,expected_version:oldPending.json.version})).status,404);
  assert.equal((await call('/api/jobs/cancel',a,{job_id:oldPending.json.id,expected_version:oldPending.json.version+1})).status,409);
  // New consent for exactly the same sources must not silently renew an already queued old job.
  const oldInput=payload('publish_sample',clock.now+60000,'2026-12-24'),old=await enqueue(oldInput);assert.equal(old.status,200);
  const revoked=await call('/api/onboarding/revoke',c,scoped(scope));assert.equal(revoked.status,200);
  const cancelled=await call('/api/jobs/cancel',a,{job_id:oldPending.json.id,expected_version:oldPending.json.version});
  assert.equal(cancelled.status,200);assert.equal(cancelled.json.state,'cancelled');
  const journal=await call('/api/jobs/history?id='+oldPending.json.id,a);assert.deepEqual(journal.json.events.map((e:any)=>e.state),['queued','cancelled']);
  scope=await approve(revoked.json.version);assert.equal((await enqueue(oldInput)).status,409);clock.now+=60000;
  const stale=(await tick()).json.processed;assert.equal(stale.id,old.json.id);assert.equal(stale.state,'failed');assert.equal(stale.error_code,'AUTHORIZATION_REVOKED');assert.equal(n('portal_publications'),1);
  // Admitted claim cannot bypass later revocation.
  const queued=await enqueue(payload('publish_sample',clock.now,'2026-12-24'));assert.equal(queued.status,200);
  const claim=p!.jobs.claim(A,actor);assert.ok(claim);const rev=await call('/api/onboarding/revoke',c,scoped(scope));assert.equal(rev.status,200);
  assert.equal(p!.jobs.execute(A,actor,claim!).error_code,'AUTHORIZATION_REVOKED');assert.equal(n('portal_publications'),1);
  scope=await approve(rev.json.version);
  // Expiry DURING real reconciliation rolls back the entire tentative published report.
  const mid=await enqueue(payload('publish_sample',clock.now,'2026-12-24'));assert.equal(mid.status,200);
  const midClaim=p!.jobs.claim(A,actor);assert.ok(midClaim);trip=3;expiry=scope.expires_ms;
  const ended=p!.jobs.execute(A,actor,midClaim!);assert.equal(trip,0);assert.equal(ended.state,'failed');assert.equal(ended.error_code,'AUTHORIZATION_REVOKED');assert.equal(n('portal_publications'),1);
  const waiting=await enqueue(payload('publish_sample',clock.now,'2026-12-24'));assert.equal(waiting.status,200);clock.now=scope.expires_ms;
  const expired=(await tick()).json.processed;assert.equal(expired.id,waiting.json.id);assert.equal(expired.error_code,'AUTHORIZATION_REVOKED');assert.equal(n('portal_publications'),1);
  assert.equal((await enqueue()).status,409);assert.equal(n('reconcile_job_schedules'),0);
  assert.throws(()=>p!.db.exec("UPDATE controlled_job_scopes SET fingerprint=printf('%064d',0)"),/append only/);
  validateFixtureStorage(p!.db);
  assert.equal((await call('/api/jobs',b)).json.jobs.length,0);
  assert.equal((await call('/api/jobs',a)).json.automatic_worker,false);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
