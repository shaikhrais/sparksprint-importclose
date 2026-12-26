import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
import {validateOnboardingStorage} from '../src/onboarding.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',START=Date.parse('2026-12-23T18:00:00Z');
async function setup(preload=false,dir?:string,clock={now:START}){
 const p=createPortal(preload,dir,{onboardingClock:()=>clock.now});
 await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown){
  const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);assert.ok(r.cookie);return r.cookie!}
 const view=(cookie:string)=>call('/api/onboarding',cookie);
 async function act(action:string,cookie:string,data:unknown,expected=200){const r=await call('/api/onboarding/'+action,cookie,data);assert.equal(r.status,expected,JSON.stringify(r.json));return r.json}
 const n=(table:string,t:string)=>Number(p.db.prepare('SELECT count(*) n FROM '+table+' WHERE tenant_id=?').get(t)?.n);
 return {...p,call,login,view,act,n,clock};
}
const scope=(q:any)=>({expected_version:q.version,scope_sha256:q.scope_sha256});
async function approved(p:Awaited<ReturnType<typeof setup>>,a:string,c:string){
 let q=await p.act('propose',a,{expected_version:0});
 q=await p.act('authorize',c,{...scope(q),confirm:true});
 return p.act('accept',a,{...scope(q),confirm:true});
}
test('W03.A exact scope, customer authorization, admin acceptance and 16-file transactional intake',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('customer-b');
  const initial=(await p.view(c)).json;assert.equal(initial.state,'not_started');assert.equal(initial.source_count,16);assert.equal(initial.live_admission,false);assert.equal(initial.source_requirements.length,16);assert.ok(initial.source_requirements.every((x:any)=>x.fields.length&&x.sha256.length===64&&x.filename===x.dataset+'.csv'));
  assert.equal(p.n('source_uploads',A),0);const accepted=await approved(p,a,c);assert.equal(accepted.state,'accepted');assert.equal(accepted.intake_ready,true);assert.equal(p.n('source_uploads',A),0);
  const result=await p.act('intake',a,scope(accepted));assert.equal(result.state,'intake_verified');assert.equal(result.intake_verified,true);assert.equal(result.history.length,4);assert.match(result.history[3].intake_sha256,/^[a-f0-9]{64}$/);
  assert.equal(p.n('source_uploads',A),16);assert.equal(p.n('staged_csv_rows',A),result.expected_rows);assert.equal(p.n('source_uploads',B),0);assert.equal((await p.view(b)).json.state,'not_started');assert.deepEqual((await p.view(c)).json.history,result.history);
  assert.equal(p.n('canonical_rows',A),0);assert.equal(p.n('reconciliation_runs',A),0);validateOnboardingStorage(p.db);
  const revoked=await p.act('revoke',c,scope(result));assert.equal(revoked.state,'revoked');assert.equal(revoked.intake_verified,false);assert.equal(p.n('source_uploads',A),16); // retained fixture receipt, never accept further controlled intake
  await p.act('intake',a,scope(revoked),409);validateOnboardingStorage(p.db);
 }finally{await p.close()}
});
test('W03.A stale, wrong role, cross-tenant scope, extra fields and no-confirmation fail closed',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('admin-b'),d=await p.login('customer-b');
  await p.act('propose',c,{expected_version:0},403);await p.act('propose',a,{expected_version:0,tenant:'TENANT-DEMO-B'},400);
  const q=await p.act('propose',a,{expected_version:0});const other=await p.act('propose',b,{expected_version:0});
  assert.notEqual(q.scope_sha256,other.scope_sha256);
  await p.act('intake',a,scope(q),409);await p.act('authorize',a,{...scope(q),confirm:true},403);
  await p.act('authorize',d,{...scope(q),confirm:true},409);await p.act('authorize',c,{...scope(q),confirm:false},400);
  await p.act('authorize',c,{...scope(q),expected_version:0,confirm:true},409);
  const r=await p.act('authorize',c,{...scope(q),confirm:true});await p.act('authorize',c,{...scope(q),confirm:true},409);
  await p.act('accept',a,{...scope(r),confirm:false},400);await p.act('revoke',a,scope(r),403);
  assert.equal(p.n('source_uploads',A),0);assert.equal(p.n('source_uploads',B),0);
  assert.equal((await p.view(c)).json.state,'authorized');assert.equal((await p.view(d)).json.state,'proposed');
 }finally{await p.close()}
});
test('W03.A automatic expiry and revocation require a new proposal and exact consent',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');const q=await approved(p,a,c);
  p.clock.now=q.expires_ms;assert.equal((await p.view(c)).json.state,'expired');await p.act('intake',a,scope(q),409);
  const next=await p.act('propose',a,{expected_version:q.version});assert.notEqual(next.scope_sha256,q.scope_sha256);
  await p.act('authorize',c,{...scope(next),scope_sha256:q.scope_sha256,confirm:true},409);
  const revoked=await p.act('revoke',c,scope(next));assert.equal(revoked.state,'revoked');
  await p.act('authorize',c,{...scope(revoked),confirm:true},409);assert.equal(p.n('source_uploads',A),0);
  validateOnboardingStorage(p.db);
 }finally{await p.close()}
});
test('W03.A receipt write failure rolls back all staging and restores accepted scope',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');const q=await approved(p,a,c);
  p.db.exec("CREATE TRIGGER test_onboarding_failure BEFORE INSERT ON onboarding_events WHEN NEW.state='intake_verified' BEGIN SELECT RAISE(ABORT,'rollback test'); END");
  await p.act('intake',a,scope(q),500);
  assert.equal(p.n('source_uploads',A),0);assert.equal(p.n('staged_csv_rows',A),0);assert.equal(p.n('ingestion_jobs',A),0);assert.equal((await p.view(c)).json.state,'accepted');
  p.db.exec('DROP TRIGGER test_onboarding_failure');await p.act('intake',a,scope(q));assert.equal(p.n('source_uploads',A),16);
 }finally{await p.close()}
});
test('W03.A preloaded fixture intake reuses source rows; consent history survives backup/restore',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'importclose-onboarding-'));let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{
  p=await setup(true,join(dir,'source'));const a=await p.login('admin-a'),c=await p.login('customer-a');const initial=p.n('source_uploads',A);assert.equal(initial,16);
  const q=await approved(p,a,c),v=await p.act('intake',a,scope(q));assert.equal(p.n('source_uploads',A),initial);
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;restoreFixtureDatabase(join(dir,'backup'),join(dir,'restored'));
  p=await setup(true,join(dir,'restored'));const customer=await p.login('customer-a');assert.deepEqual((await p.view(customer)).json.history,v.history);validateFixtureStorage(p.db);
  assert.throws(()=>p!.db.exec("UPDATE onboarding_events SET scope_sha='bad'"),/append only/);
  assert.throws(()=>p!.db.exec('DELETE FROM onboarding_events'),/append only/);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
test('W03.A v12 fixture upgrade preserves existing records and adds empty journal',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'importclose-onboarding-migration-'));let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{
  p=await setup(true,join(dir,'store'));const rows=p.n('canonical_rows',A);
  p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; DROP TABLE evidence_request_events; DROP TABLE evidence_requests; DROP TABLE onboarding_events; PRAGMA user_version=12');await p.close();p=undefined;
  p=await setup(true,join(dir,'store'));assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);assert.equal(p.n('canonical_rows',A),rows);
  const c=await p.login('customer-a');assert.equal((await p.view(c)).json.state,'not_started');
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
