import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createPortal} from '../src/portal.ts';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

type Operation='request'|'draft-quote'|'acknowledge'|'withdraw'|'replay'|'view'|'locked-draft';
for(const operation of ['request','draft-quote','acknowledge','withdraw','replay','view','locked-draft'] as const)test('pilot scope access at SQLite transaction boundary: '+operation,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-scope-race-'));
 const p=createPortal(false,dir,{controlled:true});
 let other:DatabaseSync|undefined;
 const exec=p.db.exec.bind(p.db);
 try{
  await new Promise<void>((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
  const address=p.server.address();assert.ok(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port;
  const call=async(path:string,cookie='',payload?:unknown)=>{
   const headers:Record<string,string>={};if(cookie)headers.Cookie=cookie;
   if(payload!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
   const r=await fetch(base+path,{headers,method:payload===undefined?'GET':'POST',...(payload===undefined?{}:{body:JSON.stringify(payload)})});
   return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const login=async(persona:string)=>{const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!};
  const a=await login('admin-a'),c=await login('customer-a'),b=await login('customer-b');
  const request={request_id:randomUUID(),expected_version:0,direction:'import',services:['purchase'],shipments:5,labour_rate_minor:3500,confirm:true};
  let draft:any,ack:any,withdraw:any;
  if(operation!=='request'){
   const requested=await call('/api/pilot-scope/request',c,request);assert.equal(requested.status,200);
   const s=requested.body.scope;
   draft={request_id:randomUUID(),expected_version:1,scope_sha256:s.scope_sha256,setup_minor:20000,monthly_minor:5000,confirm:true};
   withdraw={request_id:randomUUID(),expected_version:1,scope_sha256:s.scope_sha256,confirm:true};
   if(operation==='acknowledge'){
    const quoted=await call('/api/pilot-scope/draft-quote',a,draft);assert.equal(quoted.status,200);
    ack={request_id:randomUUID(),expected_version:2,quote_sha256:quoted.body.quote.quote_sha256,confirm:true};
   }
  }
  const snapshot=()=>({
   journal:p.db.prepare('SELECT * FROM pilot_scope_events ORDER BY tenant_id,version').all(),
   audit:p.db.prepare("SELECT * FROM audit_events WHERE operation LIKE 'fixture_pilot_scope_%' ORDER BY id").all()
  });
  const before=snapshot(),admin=operation==='draft-quote'||operation==='locked-draft',user=admin?'PORTAL_ADMIN_A':'ALICE';
  other=new DatabaseSync(join(dir,'portal.sqlite'));
  other.exec('PRAGMA busy_timeout=0');
  let attempted=false,blocked=false;
  // Deterministically interleave a real separate connection at the existing transaction boundary.
  // The production path is untouched; only this synthetic fixture's DB method is instrumented.
  p.db.exec=(sql:string)=>{
   if(sql==='BEGIN IMMEDIATE'&&!attempted){
    attempted=true;
    if(operation==='locked-draft'){
     exec(sql);
     assert.throws(()=>other!.prepare("UPDATE memberships SET enabled=0 WHERE tenant_id='TENANT-DEMO-A' AND user_id=?").run(user),/locked/i);
     blocked=true;return;
    }
    if(operation==='acknowledge')other!.prepare('UPDATE users SET enabled=0 WHERE id=?').run(user);
    else other!.prepare("UPDATE memberships SET enabled=0 WHERE tenant_id='TENANT-DEMO-A' AND user_id=?").run(user);
   }
   exec(sql);
  };
  const r=operation==='view'?await call('/api/pilot-scope',c):
   operation==='request'||operation==='replay'?await call('/api/pilot-scope/request',c,request):
   admin?await call('/api/pilot-scope/draft-quote',a,draft):
   operation==='acknowledge'?await call('/api/pilot-scope/acknowledge',c,ack):
   await call('/api/pilot-scope/withdraw',c,withdraw);
  p.db.exec=exec;
  assert.ok(attempted,'membership and journal must share a SQLite transaction');
  if(operation==='locked-draft'){
   assert.ok(blocked);assert.equal(r.status,200);assert.equal(r.body.state,'quote_drafted');
   const after=snapshot();assert.equal(after.journal.length,before.journal.length+1);assert.equal(after.audit.length,before.audit.length+1);
  }else{
   assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.error,'PILOT_SCOPE_DENIED');
   assert.deepEqual(snapshot(),before,'no unauthorized append or successful audit, including replay');
   assert.equal((await call('/api/pilot-scope',admin?a:c)).status,401);
  }
  assert.equal((await call('/api/pilot-scope',b)).body.state,'not_started','independent tenant retains access');
  assert.equal(Number(p.db.prepare('SELECT count(*) n FROM portal_publications').get()?.n),0);
 }finally{
  p.db.exec=exec;other?.close();await p.close();rmSync(dir,{recursive:true,force:true});
 }
});
