import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortal} from '../src/portal.ts';
import {validateFixtureStorage} from '../src/fixture-storage.ts';
import {randomUUID} from 'node:crypto';
import {realPilotAdmission} from '../src/pilot.ts';
import {liveAdmission} from '../src/connectors.ts';
test('W11.A integrated two-tenant handover: consent, intake, reconciliation, request, report receipt, dry-run and no live admission',async()=>{
 const p=createPortal(false);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function call(path:string,cookie='',body?:unknown,status=200){
  const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
  const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const json=await r.json();assert.equal(r.status,status,path+' '+JSON.stringify(json));return {json,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 const get=async(path:string,c:string)=>(await call(path,c)).json;
 const post=async(path:string,c:string,b:unknown)=>(await call(path,c,b)).json;
 const login=async(persona:string)=>(await call('/api/session','',{persona})).cookie!;
 try{
  const a=await login('admin-a'),c=await login('customer-a'),b=await login('admin-b'),d=await login('customer-b');
  const scope=(v:any)=>({expected_version:v.version,scope_sha256:v.scope_sha256});
  for(const [admin,customer,n,cost] of [[a,c,9,'2311000'],[b,d,0,'1656000']] as const){
   let q=await post('/api/onboarding/propose',admin,{expected_version:0});
   q=await post('/api/onboarding/authorize',customer,{...scope(q),confirm:true});
   q=await post('/api/onboarding/accept',admin,{...scope(q),confirm:true});
   q=await post('/api/onboarding/intake',admin,scope(q));assert.equal(q.intake_verified,true);assert.equal(q.source_count,16);
   await post('/api/promote',admin,{});await post('/api/reconcile',admin,{as_of:'2026-12-23'});
   const dash=await get('/api/dashboard',customer);assert.equal(dash.layers.length,10);assert.equal(dash.reports.length,4);assert.equal(dash.reports.flatMap((r:any)=>r.findings).length,n);
   const roll=dash.reports.find((r:any)=>r.rule_group==='cost_audit');assert.equal(roll.outputs.landed_costs[0].total_minor,cost);
   const candidates=(await get('/api/evidence-requests',admin)).candidates;assert.equal(candidates.length,n);
   if(n){const x=candidates.find((v:any)=>v.datasets.length);let r=await post('/api/evidence-requests/create',admin,{issue_id:x.issue_id,expected_version:x.version,dataset:x.datasets[0],kind:'confirm_record'});r=await post('/api/evidence-requests/respond',customer,{id:r.id,expected_version:r.version,response:'correction_needed'});r=await post('/api/evidence-requests/close',admin,{id:r.id,expected_version:r.version});assert.equal(r.state,'closed')}
   const publication=(await get('/api/publications',admin)).publications[0],preview=await get('/api/review-exports/preview',admin);
   const approved=await post('/api/review-exports/release',admin,{publication_id:publication.id,approval_sha256:preview.approval_sha256});
   const receipt=await post('/api/review-exports/ack',customer,{export_id:approved.id,snapshot_sha256:approved.snapshot_sha256});assert.equal(receipt.acknowledged,true);
   const healthBefore=(await get('/api/operations',admin)).publication;
   const jobs=await get('/api/jobs',admin);
   const queued=await post('/api/jobs/enqueue',admin,{request_id:randomUUID(),mode:'dry_run',as_of:'2026-12-23',due_ms:jobs.server_ms});assert.equal(queued.state,'queued');
   await post('/api/jobs/tick',admin,{});const health=await get('/api/operations',admin);assert.equal(health.health.reconciliation_jobs.succeeded,1);assert.deepEqual(health.publication,healthBefore);
   assert.equal((await get('/api/operations',customer)).health,undefined);
  }
  assert.equal((await get('/api/evidence-requests',d)).requests.length,0);assert.equal((await get('/api/evidence-requests',c)).requests.length,1);
  const own=(await get('/api/review-exports',c)).exports[0];await call('/api/review-exports/item?id='+own.id,d,undefined,404);
  assert.equal(realPilotAdmission().allowed,false);assert.equal(liveAdmission().allowed,false);validateFixtureStorage(p.db);
 }finally{await p.close()}
});
