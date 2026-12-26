import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
const A='TENANT-DEMO-A';
async function setup(dir?:string){
 const p=createPortal(true,dir);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown){const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 async function view(c:string){const r=await call('/api/evidence-requests',c);assert.equal(r.status,200);return r.json}
 async function act(action:string,c:string,body:unknown,code=200){const r=await call('/api/evidence-requests/'+action,c,body);assert.equal(r.status,code,JSON.stringify(r.json));return r.json}
 async function candidate(c:string){const q=(await view(c)).candidates.find((x:any)=>x.datasets.length);assert.ok(q);return {issue_id:q.issue_id,expected_version:q.version,dataset:q.datasets[0],kind:'confirm_record'}}
 return {...p,call,login,view,act,candidate};
}
const key=(r:any)=>({id:r.id,expected_version:r.version});
test('W09.B request-response-close is tenant scoped and does not mutate source findings or publications',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('customer-b');
  const prior=p.db.prepare('SELECT count(*) n FROM reconciliation_findings').get();const req=await p.candidate(a);
  const r=await p.act('create',a,req);assert.equal(r.state,'requested');assert.equal(r.history.length,1);assert.equal((await p.view(c)).candidates.length,0);assert.equal((await p.view(b)).requests.length,0);
  await p.act('create',a,req,409);await p.act('respond',b,{...key(r),response:'matches_sample'},404);await p.act('close',a,key(r),409);
  const reply=await p.act('respond',c,{...key(r),response:'correction_needed'});assert.equal(reply.history[1].response,'correction_needed');
  const done=await p.act('close',a,key(reply));assert.equal(done.state,'closed');assert.equal(done.history.length,3);
  assert.deepEqual(p.db.prepare('SELECT count(*) n FROM reconciliation_findings').get(),prior);assert.deepEqual((await p.view(c)).requests[0],done);assert.equal((await p.view(c)).external_delivery,false);
  assert.ok((await p.call('/api/operations',c)).json.activity.some((x:any)=>x.category==='evidence_closed'));validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W09.B wrong role, arbitrary dataset, stale version and unstructured payload are rejected',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('admin-b'),req=await p.candidate(a);
  await p.act('create',c,req,403);await p.act('create',b,req,404);await p.act('create',a,{...req,dataset:'not_a_dataset'},400);await p.act('create',a,{...req,expected_version:999},409);
  await p.act('create',a,{...req,notes:'sample'},400);const r=await p.act('create',a,req);
  await p.act('respond',a,{...key(r),response:'matches_sample'},403);await p.act('respond',c,{...key(r),response:'raw note'},400);await p.act('respond',c,{...key(r),expected_version:999,response:'matches_sample'},409);
  const cancelled=await p.act('cancel',a,key(r));assert.equal(cancelled.state,'cancelled');await p.act('respond',c,{...key(cancelled),response:'matches_sample'},409);
 }finally{await p.close()}
});
test('W09.B newer publication makes prior request stale; admin may cancel history',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');const r=await p.act('create',a,await p.candidate(a));
  const pub=await p.call('/api/reconcile',a,{as_of:'2026-12-24'});assert.equal(pub.status,200);
  assert.equal((await p.view(c)).requests[0].current,false);await p.act('respond',c,{...key(r),response:'matches_sample'},409);await p.act('cancel',a,key(r));validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W09.B event write failure rolls back request and backup/restore preserves replied history',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-evidence-'));let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{
  p=await setup(join(dir,'source'));const a=await p.login('admin-a'),c=await p.login('customer-a'),req=await p.candidate(a);
  p.db.exec("CREATE TRIGGER test_evidence_fail BEFORE INSERT ON evidence_request_events BEGIN SELECT RAISE(ABORT,'test'); END");
  await p.act('create',a,req,500);assert.equal((await p.view(c)).requests.length,0);p.db.exec('DROP TRIGGER test_evidence_fail');
  const r=await p.act('create',a,req),reply=await p.act('respond',c,{...key(r),response:'unavailable'});
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;restoreFixtureDatabase(join(dir,'backup'),join(dir,'restore'));
  p=await setup(join(dir,'restore'));const d=await p.login('customer-a');assert.deepEqual((await p.view(d)).requests[0],reply);
  assert.throws(()=>p!.db.exec('DELETE FROM evidence_request_events'),/append only/);validateFixtureStorage(p.db);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W09.B v13 migration preserves source and onboarding history; new request journal empty',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-evidence-migration-'));let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{p=await setup(join(dir,'store'));const count=p.db.prepare('SELECT count(*) n FROM reconciliation_findings').get();p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; DROP TABLE evidence_request_events; DROP TABLE evidence_requests; PRAGMA user_version=13');await p.close();p=undefined;
  p=await setup(join(dir,'store'));assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);assert.deepEqual(p.db.prepare('SELECT count(*) n FROM reconciliation_findings').get(),count);assert.equal((await p.view(await p.login('admin-a'))).requests.length,0);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
