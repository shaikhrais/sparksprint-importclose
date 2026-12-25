import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {createPortal} from '../src/portal.ts';
async function setup(preload=true){
 const p=createPortal(preload);await new Promise<void>(resolve=>p.server.listen(0,'127.0.0.1',resolve));const a=p.server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
 const call=async(path:string,method='GET',payload:unknown={},cookie='',origin=base)=>{
  const headers:Record<string,string>={};if(cookie)headers.Cookie=cookie;if(method==='POST'){headers['Content-Type']='application/json';headers.Origin=origin}
  const res=await fetch(base+path,{method,headers,...(method==='POST'?{body:JSON.stringify(payload)}:{})});const json=await res.json();return {status:res.status,json,cookie:res.headers.get('set-cookie')?.split(';')[0],headers:res.headers};
 };
 const login=async(persona:string,old='')=>{const r=await call('/api/session','POST',{persona},old);assert.equal(r.status,200);assert.ok(r.cookie);return r.cookie!};
 return {...p,base,call,login};
}
test('preloaded portal uses real staged source and canonical promotion pipeline, customer sees all ten layers',async()=>{
 const p=await setup();try{
  const a=await p.login('customer-a'),r=await p.call('/api/dashboard','GET',{},a);assert.equal(r.status,200);assert.equal(r.json.mode,'customer');assert.equal(r.json.sources,undefined);assert.deepEqual(r.json.progress,{expected:16,staged:16,promoted:16,reported:true});assert.equal(r.json.reports.length,4);
  const roll=r.json.reports.find((x:any)=>x.rule_group==='cost_audit').outputs;assert.equal(roll.overall_candidate_count,9);assert.equal(roll.landed_costs[0].total_minor,'2311000');assert.equal(roll.layer_summary.length,10);assert.equal(p.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,32);assert.equal(p.db.prepare('SELECT count(*) n FROM promotion_uploads').get()?.n,32);
  const b=await p.login('customer-b'),clean=await p.call('/api/dashboard','GET',{},b);assert.equal(clean.json.reports[3].outputs.overall_candidate_count,0);assert.equal(clean.json.reports[3].outputs.landed_costs[0].total_minor,'1656000');
 }finally{await p.close()}
});
test('fresh empty sample follows explicit stage, approved mapping/promotion and reconciliation ordering',async()=>{
 const p=await setup(false);try{
  const a=await p.login('admin-a'),empty=await p.call('/api/dashboard','GET',{},a);assert.equal(empty.json.progress.staged,0);assert.equal(empty.json.reports.length,0);
  assert.equal((await p.call('/api/promote','POST',{},a)).status,409);assert.equal((await p.call('/api/reconcile','POST',{as_of:'2026-12-23'},a)).status,409);
  const stage=await p.call('/api/stage','POST',{},a);assert.equal(stage.status,200);assert.equal(stage.json.sources.length,16);
  assert.equal((await p.call('/api/promote','POST',{},a)).status,200);assert.equal((await p.call('/api/reconcile','POST',{as_of:'2026-12-23'},a)).json.candidate_count,9);
  const second=await p.call('/api/reconcile','POST',{as_of:'2026-12-23'},a);assert.equal(second.json.reused,true);assert.equal(p.db.prepare('SELECT count(*) n FROM reconciliation_runs').get()?.n,4);
  assert.equal((await p.call('/api/stage','POST',{},a)).status,200);assert.equal((await p.call('/api/promote','POST',{},a)).json.duplicate,true);assert.equal(p.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,16);
  const b=await p.login('customer-b');assert.equal((await p.call('/api/dashboard','GET',{},b)).json.progress.staged,0);
 }finally{await p.close()}
});
test('customer read-only and admin scope cannot read or mark another tenant finding',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),c=await p.login('customer-a'),d=(await p.call('/api/dashboard','GET',{},a)).json;
  const run=d.reports[0],f=run.findings[0],q='/api/evidence?run_id='+run.run_id+'&issue_id='+f.issue_id;
  assert.equal((await p.call(q,'GET',{},a)).status,200);assert.equal((await p.call(q,'GET',{},b)).status,404);assert.equal((await p.call(q,'GET',{},c)).status,403);
  for(const path of ['/api/stage','/api/promote','/api/reconcile','/api/review'])assert.equal((await p.call(path,'POST',{},c)).status,403);
  assert.equal((await p.call('/api/review','POST',{run_id:run.run_id,issue_id:f.issue_id,state:'reviewed'},b)).status,404);
  const ev=(await p.call(q,'GET',{},a)).json.evidence;assert.ok(ev.every((e:any)=>e.source_sha256.length===64&&e.source_row>0&&e.data));
 }finally{await p.close()}
});
test('review workflow is append-only, visible to same tenant customer, never changes finding or cost',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),d=(await p.call('/api/dashboard','GET',{},a)).json;
  const run=d.reports[0],f=run.findings[0],ids={run_id:run.run_id,issue_id:f.issue_id};
  assert.equal((await p.call('/api/review','POST',{...ids,state:'reviewed',note:'extra'},a)).status,400);
  assert.equal((await p.call('/api/review','POST',{...ids,state:['reviewed']},a)).status,400);
  assert.equal((await p.call('/api/review','POST',{...ids,state:'needs_evidence'},a)).status,200);
  assert.equal((await p.call('/api/review','POST',{...ids,state:'reviewed'},a)).json.candidate_status,'candidate_review');
  const after=(await p.call('/api/dashboard','GET',{},c)).json;assert.equal(after.reviews[0].state,'reviewed');assert.deepEqual(after.reports,d.reports);assert.equal(p.db.prepare('SELECT count(*) n FROM finding_reviews').get()?.n,2);assert.throws(()=>p.db.exec('UPDATE finding_reviews SET state=\'reopened\''));assert.throws(()=>p.db.exec('DELETE FROM finding_reviews'));
  await p.call('/api/reconcile','POST',{as_of:'2026-12-24'},a);assert.equal((await p.call('/api/review','POST',{...ids,state:'reopened'},a)).status,404);
 }finally{await p.close()}
});
test('loopback fixture guard, strict Origin, opaque cookie, revocation, no external payloads',async()=>{
 const p=await setup();try{
  assert.equal((await p.call('/api/dashboard')).status,401);assert.equal((await p.call('/api/session','POST',{persona:'admin-a'},'','http://evil.example')).status,403);
  assert.equal((await p.call('/api/session','POST',{persona:'admin-a',tenant:'arbitrary'})).status,400);
  const r=await p.call('/api/session','POST',{persona:'admin-a'});assert.match(r.headers.get('set-cookie')??'',/HttpOnly; SameSite=Strict/);assert.ok(!JSON.stringify(r.json).includes('token'));const a=r.cookie!;
  assert.equal((await p.call('/api/stage','POST',{bytes:'real content'},a)).status,400);assert.equal((await p.call('/api/reconcile','POST',{as_of:'2026-02-30'},a)).status,400);
  const b=await p.login('customer-b',a);assert.equal((await p.call('/api/dashboard','GET',{},a)).status,401);assert.equal((await p.call('/api/logout','POST',{},b)).status,200);assert.equal((await p.call('/api/dashboard','GET',{},b)).status,401);
  const host=await new Promise<number|undefined>((resolve,reject)=>{const r=request(p.base+'/',{headers:{Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode)});r.on('error',reject);r.end()});assert.equal(host,403);
 }finally{await p.close()}
});
test('static files served safely with local assets, restrictive CSP, no traversal or external API',async()=>{
 const p=await setup();try{
  const root=await fetch(p.base+'/');assert.equal(root.status,200);assert.match(root.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);assert.match(await root.text(),/ImportClose/);
  for(const path of ['/style.css','/app.js','/made-in-canada.webp','/port-illustration.png','/document-illustration.png','/integration-illustration.png','/components.js','/icons.js','/favicon.svg','/favicon.ico','/favicon-32.png','/apple-touch-icon.png','/manifest.webmanifest','/sw.js','/pwa-register.js','/pwa-icon-192.png','/pwa-icon-512.png','/pwa-icon-maskable.png','/pwa-touch.png'])assert.equal((await fetch(p.base+path)).status,200);
  assert.equal((await fetch(p.base+'/fixtures/exception/packet.json')).status,401);
 }finally{await p.close()}
});
test('disabled membership blocks existing portal session every request',async()=>{
 const p=await setup();try{const a=await p.login('admin-a');p.db.prepare("UPDATE memberships SET enabled=0 WHERE tenant_id='TENANT-DEMO-A' AND user_id='PORTAL_ADMIN_A'").run();assert.equal((await p.call('/api/dashboard','GET',{},a)).status,401);assert.equal((await p.call('/api/stage','POST',{},a)).status,401)}finally{await p.close()}
});
