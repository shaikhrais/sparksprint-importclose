import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortal} from '../src/portal.ts';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {PILOT_SERVICES,createPilotScope} from '../src/pilot-scope.ts';
import {backupFixtureDatabase,restoreFixtureDatabase} from '../src/fixture-storage.ts';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('fictional request, manually drafted quote, verified receipt and durable tenant isolation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-pilot-scope-'));let p:ReturnType<typeof createPortal>|undefined;
 async function start(){p=createPortal(false,dir);await new Promise<void>((resolve,reject)=>{p!.server.once('error',reject);p!.server.listen(0,'127.0.0.1',resolve)});
  const address=p.server.address();assert.ok(address&&typeof address!=='string');const base='http://127.0.0.1:'+address.port;
  const call=async(path:string,cookie='',payload?:unknown)=>{
   const headers:Record<string,string>={};if(cookie)headers.Cookie=cookie;
   if(payload!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
   const r=await fetch(base+path,{headers,method:payload===undefined?'GET':'POST',...(payload===undefined?{}:{body:JSON.stringify(payload)})});
   return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const login=async(persona:string)=>{const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!};
  return {call,login}
 }
 try{
  let {call,login}=await start();
  const a=await login('admin-a'),c=await login('customer-a'),b=await login('customer-b'),initial=await call('/api/pilot-scope',c);
  assert.equal(initial.status,200);assert.equal(initial.body.state,'not_started');assert.equal(initial.body.version,0);assert.equal(initial.body.commercial_commitment,false);
  const request={request_id:randomUUID(),expected_version:0,direction:'import',services:['purchase','suppliers'],shipments:20,labour_rate_minor:3500,confirm:true};
  for(const payload of [{...request,direction:'export'},{...request,services:['purchase','purchase']},{...request,labour_rate_minor:NaN},{...request,shipments:10001},{...request,confirm:false},{...request,tenant_id:'TENANT-DEMO-B'}])assert.equal((await call('/api/pilot-scope/request',c,payload)).status,400);
  assert.equal((await call('/api/pilot-scope/request',a,request)).status,403);
  const requested=await call('/api/pilot-scope/request',c,request);assert.equal(requested.status,200);const s=requested.body.scope;assert.deepEqual(s.services,['suppliers','purchase']);assert.equal(s.manual_minutes,28);assert.equal(s.assisted_minutes,14);assert.equal(s.monthly_minutes,280);assert.equal(s.illustrative_labour_value_minor,16333);
  assert.equal((await call('/api/pilot-scope/request',c,request)).body.duplicate,true);
  assert.equal((await call('/api/pilot-scope/request',c,{...request,shipments:21})).status,409);
  assert.equal((await call('/api/pilot-scope/request',c,{...request,request_id:randomUUID()})).status,409);
  assert.equal((await call('/api/pilot-scope',b)).body.state,'not_started');
  const draft={request_id:randomUUID(),expected_version:1,scope_sha256:s.scope_sha256,setup_minor:25000,monthly_minor:10000,confirm:true};
  assert.equal((await call('/api/pilot-scope/draft-quote',c,draft)).status,403);
  assert.equal((await call('/api/pilot-scope/draft-quote',a,{...draft,setup_minor:-1})).status,400);
  assert.equal((await call('/api/pilot-scope/draft-quote',a,{...draft,scope_sha256:'a'.repeat(64)})).status,409);
  const drafted=await call('/api/pilot-scope/draft-quote',a,draft);assert.equal(drafted.status,200);assert.equal(drafted.body.state,'quote_drafted');assert.equal(drafted.body.quote.setup_minor,25000);assert.equal(drafted.body.quote.monthly_minor,10000);assert.equal(drafted.body.quote.commercial_commitment,false);
  const ack={request_id:randomUUID(),expected_version:2,quote_sha256:drafted.body.quote.quote_sha256,confirm:true};
  assert.equal((await call('/api/pilot-scope/acknowledge',b,ack)).status,409);
  assert.equal((await call('/api/pilot-scope/acknowledge',c,{...ack,quote_sha256:'b'.repeat(64)})).status,409);
  const receipt=await call('/api/pilot-scope/acknowledge',c,ack);assert.equal(receipt.status,200);assert.equal(receipt.body.state,'receipt_acknowledged');assert.equal(receipt.body.live_admission,false);assert.equal(receipt.body.commercial_commitment,false);
  assert.equal((await call('/api/onboarding',c)).body.state,'not_started');
  assert.equal(Number(p!.db.prepare('SELECT count(*) AS n FROM portal_publications').get()?.n),0);
  assert.throws(()=>p!.db.exec("UPDATE pilot_scope_events SET state='withdrawn' WHERE version=1"),/append only/);
  const withdraw={request_id:randomUUID(),expected_version:3,scope_sha256:s.scope_sha256,confirm:true};
  const withdrawn=await call('/api/pilot-scope/withdraw',c,withdraw);assert.equal(withdrawn.status,200);assert.equal(withdrawn.body.state,'withdrawn');
  assert.deepEqual(withdrawn.body.history.map((x:any)=>x.role),['customer','admin','customer','customer']);
  assert.equal(Number(p!.db.prepare("SELECT count(*) AS n FROM audit_events WHERE operation LIKE 'fixture_pilot_scope_%'").get()?.n),4);
  const backup=await backupFixtureDatabase(p!.db,join(dir,'backup'));assert.match(backup,/^[a-f0-9]{64}$/);
  await p!.close();p=undefined;
  assert.equal(restoreFixtureDatabase(join(dir,'backup'),join(dir,'restored')),backup);
  const copy=createPortal(false,join(dir,'restored'));try{assert.deepEqual(createPilotScope(copy.db).view('TENANT-DEMO-A','ALICE'),withdrawn.body)}finally{copy.db.close()}
  ({call,login}=await start());const reread=await call('/api/pilot-scope',await login('customer-a'));assert.deepEqual(reread.body,withdrawn.body);
  assert.equal((await call('/api/pilot-scope',await login('admin-b'))).body.state,'not_started');
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});


test('server illustrative task assumptions exactly match the existing browser planner catalogue',()=>{
 const src=readFileSync(new URL('../portal/service-planner.js',import.meta.url),'utf8');
 const found=src.split('\n').filter(line=>/manual:\d+,assisted:\d+/.test(line)).map(line=>{const id=line.match(/id:'([^']+)'/)?.[1],time=line.match(/manual:(\d+),assisted:(\d+)/)!;return [id,Number(time[1]),Number(time[2])]});
 assert.deepEqual(found,PILOT_SERVICES.map(row=>[...row]));
});
test('v14 private fixture migration adds empty pilot scope journal without changing stored sample publications',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-pilot-v14-'));let p:ReturnType<typeof createPortal>|undefined;
 try{
  p=createPortal(true,dir);const before=p.db.prepare('SELECT tenant_id,id,as_of FROM portal_publications ORDER BY id').all();assert.equal(before.length,2);
  p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; PRAGMA user_version=14');p.db.close();p=undefined;
  p=createPortal(true,dir);assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);assert.equal(Number(p.db.prepare('SELECT count(*) n FROM pilot_scope_events').get()?.n),0);
  assert.deepEqual(p.db.prepare('SELECT tenant_id,id,as_of FROM portal_publications ORDER BY id').all(),before);
 }finally{if(p)p.db.close();rmSync(dir,{recursive:true,force:true})}
});
