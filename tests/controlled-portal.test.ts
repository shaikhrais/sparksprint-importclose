import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase} from '../src/fixture-storage.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',date='2026-12-23';
test('controlled fixture requires distinct durable store and active, exact approved source scope; no legacy bypass',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-controlled-')),store=join(dir,'controlled'),clock={now:Date.parse('2026-12-23T18:00:00Z')};
 let p:ReturnType<typeof createPortal>|undefined,writer:DatabaseSync|undefined,probe=false,writerBlocked=false;
 const now=()=>{if(probe&&writer){probe=false;try{writer.exec('BEGIN IMMEDIATE');writer.exec('ROLLBACK');writerBlocked=false}catch(e){writerBlocked=/locked/i.test(String(e))}}return clock.now};
 async function start(){
  p=createPortal(false,store,{controlled:true,onboardingClock:now});
  await new Promise<void>(resolve=>p!.server.listen(0,'127.0.0.1',resolve));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
  const call=async(path:string,cookie='',body?:unknown)=>{
   const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
   const r=await fetch(base+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
  return {call,login};
 }
 const scoped=(q:any)=>({expected_version:q.version,scope_sha256:q.scope_sha256});
 try{
  assert.throws(()=>createPortal(true,store,{controlled:true}),/empty persistent/);
  assert.throws(()=>createPortal(false,undefined,{controlled:true}),/empty persistent/);
  assert.throws(()=>createPortal(false,store,{controlled:true,scheduler:true}),/no scheduler/);
  let {call,login}=await start();let a=await login('admin-a'),c=await login('customer-a'),b=await login('admin-b');
  const n=(table:string,t=A)=>Number(p!.db.prepare('SELECT count(*) n FROM '+table+' WHERE tenant_id=?').get(t)?.n);
  async function approve(version:number){let q=(await call('/api/onboarding/propose',a,{expected_version:version})).json;q=(await call('/api/onboarding/authorize',c,{...scoped(q),confirm:true})).json;return (await call('/api/onboarding/accept',a,{...scoped(q),confirm:true})).json}
  assert.equal((await call('/api/dashboard',a)).json.controlled_intake_required,true);
  for(const [path,body] of [['/api/stage',{}],['/api/promote',{}],['/api/reconcile',{as_of:date}],['/api/ocr/prepare',{dataset:'invoices'}],['/api/ocr/import',{as_of:date}],['/api/jobs/schedule',{}],['/api/review-exports/release',{publication_id:1,approval_sha256:'a'.repeat(64)}]] as const)assert.equal((await call(path,a,body)).status,409,path);
  assert.equal((await call('/api/jobs/tick',a,{})).json.processed,null);
  assert.equal(n('source_uploads'),0);assert.equal(n('canonical_rows'),0);assert.equal(n('portal_publications'),0);
  const accepted=await approve(0);assert.equal(accepted.state,'accepted');
  assert.equal((await call('/api/promote',a,{})).status,409);
  p!.db.prepare("UPDATE users SET enabled=0 WHERE id='ALICE'").run();assert.equal((await call('/api/onboarding/intake',a,scoped(accepted))).status,409);assert.equal(n('source_uploads'),0);
  p!.db.prepare("UPDATE users SET enabled=1 WHERE id='ALICE'").run();c=await login('customer-a');
  const intake=await call('/api/onboarding/intake',a,scoped(accepted));assert.equal(intake.status,200,JSON.stringify(intake.json));assert.equal(intake.json.state,'intake_verified');assert.equal(n('source_uploads'),16);
  assert.equal((await call('/api/dashboard',a)).json.controlled_intake_ready,true);assert.equal((await call('/api/dashboard',b)).json.controlled_intake_ready,false);assert.equal(n('source_uploads',B),0);
  const row=p!.db.prepare('SELECT tenant_id,upload_id,row_no,cells FROM staged_csv_rows WHERE tenant_id=? LIMIT 1').get(A)!;
  p!.db.prepare('UPDATE staged_csv_rows SET cells=? WHERE tenant_id=? AND upload_id=? AND row_no=?').run('[]',A,row.upload_id,row.row_no);
  assert.equal((await call('/api/promote',a,{})).status,422);assert.equal(n('canonical_rows'),0);
  p!.db.prepare('UPDATE staged_csv_rows SET cells=? WHERE tenant_id=? AND upload_id=? AND row_no=?').run(row.cells,A,row.upload_id,row.row_no);
  writer=new DatabaseSync(join(store,'portal.sqlite'));
  async function protectedCall(path:string,body:unknown){probe=true;writerBlocked=false;const r=await call(path,a,body);assert.equal(probe,false,'current scope was checked '+path);assert.equal(writerBlocked,true,'competing writer blocked while checking authority '+path);return r}
  assert.equal((await protectedCall('/api/promote',{})).status,200);assert.equal((await protectedCall('/api/reconcile',{as_of:date})).status,200);
  let v=(await call('/api/review-exports/preview',a)).json;
  assert.equal((await protectedCall('/api/review-exports/release',{publication_id:v.snapshot.publication_id,approval_sha256:v.approval_sha256})).status,200);writer.close();writer=undefined;
  const revoked=await call('/api/onboarding/revoke',c,scoped(intake.json));assert.equal(revoked.status,200);
  assert.equal((await call('/api/reconcile',a,{as_of:'2026-12-24'})).status,409);
  assert.equal((await call('/api/review-exports/release',a,{publication_id:v.snapshot.publication_id,approval_sha256:v.approval_sha256})).status,409);
  assert.equal(n('portal_publications'),1);assert.equal(n('review_exports'),1);
  assert.equal((await call('/api/dashboard',c)).json.reports.length,4); // historical reads remain intact
  await backupFixtureDatabase(p!.db,join(dir,'backup'));await p!.close();p=undefined;
  assert.throws(()=>createPortal(false,store),/mode mismatch/);
  restoreFixtureDatabase(join(dir,'backup'),join(dir,'restored'));assert.throws(()=>createPortal(false,join(dir,'restored')),/mode mismatch/);
  ({call,login}=await start());a=await login('admin-a');c=await login('customer-a');
  assert.equal((await call('/api/dashboard',a)).json.controlled_intake_ready,false);
  const renewed=await approve(revoked.json.version),next=await call('/api/onboarding/intake',a,scoped(renewed));assert.equal(next.status,200);
  assert.equal((await call('/api/reconcile',a,{as_of:'2026-12-24'})).status,200);
  clock.now=next.json.expires_ms;assert.equal((await call('/api/promote',a,{})).status,409);assert.equal((await call('/api/reconcile',a,{as_of:'2026-12-25'})).status,409);
  assert.equal(n('portal_publications'),2);assert.equal(n('portal_publications',B),0);
 }finally{writer?.close();if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
