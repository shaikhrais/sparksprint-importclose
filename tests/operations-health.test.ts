import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',ADMIN='PORTAL_ADMIN_A',START=Date.parse('2026-12-23T18:00:00Z');
async function setup(dir?:string,clock={now:START},preload=true){
 const p=createPortal(preload,dir,{jobClock:()=>clock.now});await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown){const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 async function view(cookie:string){const r=await call('/api/operations',cookie);assert.equal(r.status,200);return r.json}
 return {...p,call,login,view,clock};
}
const request=(ms:number)=>({request_id:randomUUID(),mode:'dry_run',as_of:'2026-12-23',due_ms:ms});
test('W09.A admin health and customer milestones are scoped, sanitized, bounded and read-only',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('admin-b');
  const before=p.db.prepare('SELECT count(*) n FROM audit_events').get()?.n;
  const initial=await p.view(a);assert.equal(initial.publication.count,1);assert.equal(initial.health.ingestion_jobs.succeeded,16);assert.equal(initial.health.backup_status,'not_inferred_from_dashboard');
  assert.equal(p.db.prepare('SELECT count(*) n FROM audit_events').get()?.n,before);assert.equal((await p.view(c)).health,undefined);
  assert.equal((await p.call('/api/operations')).status,401);
  const queued=await p.call('/api/jobs/enqueue',a,request(p.clock.now));assert.equal(queued.status,200);
  const own=await p.view(a),other=await p.view(b);assert.equal(own.health.reconciliation_jobs.queued,1);assert.equal(own.health.due_reconciliation,1);assert.equal(other.health.reconciliation_jobs.queued,0);
  const insert=p.db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')");
  for(let i=0;i<60;i++)insert.run(A,ADMIN,'synthetic-unclassified-secret','fixture-target-marker');
  insert.run(B,'PORTAL_ADMIN_B','fixture_report_published','other-tenant-fixture-marker');
  const admin=await p.view(a),customer=await p.view(c);
  assert.equal(admin.activity.length,50);assert.ok(admin.activity.every((e:any)=>e.category==='internal_activity'&&e.role==='admin'));assert.ok(customer.activity.every((e:any)=>e.category!=='internal_activity'));
  for(const forbidden of [ADMIN,'fixture-target-marker','synthetic-unclassified-secret','other-tenant-fixture-marker','lease_token','target_id','actor_id','source_sha256'])assert.ok(!JSON.stringify(admin).includes(forbidden),forbidden);
  assert.equal(customer.live_monitoring,false);assert.equal(customer.publication.count,1);
  assert.equal((await p.call('/api/operations?tenant_id='+B,a)).status,400);
 }finally{await p.close()}
});
test('W09.A internal audit bursts cannot hide customer-visible milestones',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('customer-b');
  const initial=(await p.view(c)).activity,other=(await p.view(b)).activity;
  assert.ok(initial.some((e:any)=>e.category==='report_published'));
  const insert=p.db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)");
  for(let i=0;i<301;i++)insert.run(A,ADMIN,'synthetic_internal_event','internal-marker','allowed');
  for(let i=0;i<301;i++)insert.run(A,ADMIN,'fixture_report_published','denied-marker','denied');
  insert.run(B,'PORTAL_ADMIN_B','fixture_report_published','other-marker','allowed');
  const customer=await p.view(c),admin=await p.view(a);
  assert.deepEqual(customer.activity,initial);
  assert.equal(admin.activity.length,50);
  assert.ok(admin.activity.every((e:any)=>e.outcome==='denied'));
  assert.equal((await p.view(b)).activity.length,other.length+1);
  assert.ok(!JSON.stringify(customer).includes('marker'));
 }finally{await p.close()}
});
test('W09.A empty workspace shows no publications or false recovery evidence',async()=>{
 const p=await setup(undefined,{now:START},false);try{
  const a=await p.login('admin-a'),q=await p.view(a);assert.deepEqual(q.publication,{count:0,latest_as_of:null});assert.equal(q.approved_reports,0);assert.equal(q.health.ingestion_jobs.succeeded,0);assert.equal(q.health.requires_attention,false);assert.equal(q.onboarding.state,'not_started');
 }finally{await p.close()}
});
test('W09.A local recovery drill detects expired lease, restores journal and resumes bounded retry',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-operations-')),clock={now:START};let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{
  p=await setup(join(dir,'store'),clock);const a=await p.login('admin-a'),published=(await p.view(a)).publication;
  const q=await p.call('/api/jobs/enqueue',a,request(clock.now));assert.equal(q.status,200);const lease=p.jobs.claim(A,ADMIN);assert.ok(lease);
  assert.equal((await p.view(a)).health.reconciliation_jobs.running,1);clock.now+=180000;
  const warning=await p.view(a);assert.equal(warning.health.expired_job_leases,1);assert.equal(warning.health.requires_attention,true);
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;restoreFixtureDatabase(join(dir,'backup'),join(dir,'restore'));
  p=await setup(join(dir,'restore'),clock);const restored=await p.login('admin-a');assert.deepEqual((await p.view(restored)).health,warning.health);
  // The dashboard is observational; the existing worker performs the recovery.
  assert.equal((await p.call('/api/jobs/tick',restored,{})).status,200);assert.equal((await p.view(restored)).health.expired_job_leases,0);
  clock.now+=300000;assert.equal((await p.call('/api/jobs/tick',restored,{})).status,200);const after=await p.view(restored);assert.equal(after.health.reconciliation_jobs.succeeded,1);assert.equal(after.health.requires_attention,false);assert.deepEqual(after.publication,published);
  validateFixtureStorage(p.db);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
