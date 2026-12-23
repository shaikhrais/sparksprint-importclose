import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,appendFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
async function setup(dir?:string){
 const p=createPortal(true,dir);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown,patch:Record<string,string>={}){
  const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...patch},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json(),headers:r.headers,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 return {...p,call,login,base};
}
test('W10.A new fixture workflow endpoints fail closed for origin, auth, query, size and unsupported content',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),b=await p.login('admin-b');
  const q=(await p.call('/api/evidence-requests',a)).json.candidates.find((x:any)=>x.datasets.length);
  const data={issue_id:q.issue_id,expected_version:q.version,dataset:q.datasets[0],kind:'confirm_record'};
  const before=()=>['evidence_requests','evidence_request_events','onboarding_events','source_uploads','reconciliation_runs','portal_publications'].map(t=>p.db.prepare('SELECT count(*) n FROM '+t).get()?.n);
  const old=before();
  assert.equal((await p.call('/api/evidence-requests/create',a,data,{Origin:'https://fixture.invalid'})).status,403);
  assert.equal((await p.call('/api/evidence-requests/create',a,data,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await p.call('/api/evidence-requests/create',c,data)).status,403);
  assert.equal((await p.call('/api/evidence-requests/create',b,data)).status,404);
  assert.equal((await p.call('/api/evidence-requests/create',a,{...data,unexpected:'x'.repeat(3000)})).status,413);
  assert.equal((await p.call('/api/onboarding/propose',a,{expected_version:0},{Origin:'https://fixture.invalid'})).status,403);
  assert.equal((await p.call('/api/onboarding/propose',a+'; '+a,{expected_version:0})).status,401);
  assert.equal((await p.call('/api/evidence-requests?tenant_id=TENANT-DEMO-B',a)).status,400);
  const r=await p.call('/api/operations',a);assert.equal(r.status,200);
  assert.match(r.headers.get('content-security-policy')??'',/default-src 'none'/);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(before(),old);assert.equal((await p.call('/api/logout',a,{})).status,200);assert.equal((await p.call('/api/evidence-requests/create',a,data)).status,401);assert.deepEqual(before(),old);
 }finally{await p.close()}
});
test('W10.A altered evidence request integrity and tampered backup are rejected without overwriting original',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-release-')),backup=join(dir,'backup');let p:Awaited<ReturnType<typeof setup>>|undefined;
 try{
  p=await setup(join(dir,'store'));const a=await p.login('admin-a'),c=await p.login('customer-a'),q=(await p.call('/api/evidence-requests',a)).json.candidates.find((x:any)=>x.datasets.length);
  const r=await p.call('/api/evidence-requests/create',a,{issue_id:q.issue_id,expected_version:q.version,dataset:q.datasets[0],kind:'confirm_record'});assert.equal(r.status,200);
  assert.equal((await p.call('/api/evidence-requests/respond',c,{id:r.json.id,expected_version:r.json.version,response:'matches_sample'})).status,200);
  await backupFixtureDatabase(p.db,backup);validateFixtureStorage(p.db);
  p.db.exec("DROP TRIGGER evidence_requests_no_update; UPDATE evidence_requests SET dataset='invalid_fixture_dataset'");
  assert.throws(()=>validateFixtureStorage(p!.db),/EVIDENCE_REQUEST_INTEGRITY/);
  await p.close();p=undefined;
  // Backup digest is checked before mutation of a restore target. Retain a separate original.
  appendFileSync(join(backup,'backup.sqlite'),'synthetic-tamper');
  const target=join(dir,'restore');assert.throws(()=>restoreFixtureDatabase(backup,target),/Backup digest mismatch/);
  assert.equal(existsSync(join(target,'portal.sqlite')),false);assert.equal(existsSync(join(dir,'store','portal.sqlite')),true);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
