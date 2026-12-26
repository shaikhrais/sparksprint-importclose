import test from 'node:test';
import assert from 'node:assert/strict';
import {createPortal} from '../src/portal.ts';

test('workspace context rejects stale tab reads, writes, logout and direct assets before effects',async()=>{
 const p=createPortal(false);
 try{
  await new Promise<void>((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
  const address=p.server.address();assert.ok(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
  const call=(path:string,cookie='',context='',payload?:unknown)=>{
   const headers:Record<string,string>={};
   if(cookie)headers.Cookie=cookie;if(context)headers['X-ImportClose-Workspace']=context;
   if(payload!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}
   return fetch(origin+path,{method:payload===undefined?'GET':'POST',headers,...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  };
  const login=async(persona:string,cookie='')=>{
   const r=await call('/api/session',cookie,'',{persona});assert.equal(r.status,200);
   const session=r.headers.get('set-cookie')!.split(';')[0],context=r.headers.get('x-importclose-workspace')!;
   assert.match(context,/^[a-f0-9]{48}$/);assert.ok(!session.includes(context));assert.ok(!JSON.stringify(await r.json()).includes(context));
   return {session,context};
  };
  const a=await login('admin-a'),b=await login('admin-b',a.session);
  assert.notEqual(a.context,b.context);
  assert.equal((await call('/api/dashboard',a.session,a.context)).status,401);
  assert.equal((await call('/api/dashboard','',b.context)).status,401);
  const bBefore=await (await call('/api/onboarding',b.session,b.context)).json();
  assert.equal(bBefore.state,'not_started');assert.equal(bBefore.version,0);
  for(const [path,payload] of [['/api/dashboard',undefined],['/api/onboarding/propose',{expected_version:0}],['/api/logout',{}]] as const){
   const r=await call(path,b.session,a.context,payload);assert.equal(r.status,401,path);assert.deepEqual(await r.json(),{error:'WORKSPACE_CONTEXT_CHANGED'});
  }
  for(const path of ['/api/ocr/image?dataset=invoices&digest='+'a'.repeat(64),'/api/review-exports/download?id=1&format=zip']){
   const r=await call(path+'&workspace_context='+a.context,b.session);assert.equal(r.status,401,path);assert.equal((await r.json()).error,'WORKSPACE_CONTEXT_CHANGED');
   const duplicated=await call(path+'&workspace_context='+b.context+'&workspace_context='+b.context,b.session);assert.equal(duplicated.status,401);
  }
  assert.deepEqual(await (await call('/api/onboarding',b.session,b.context)).json(),bBefore);
  const correct=await call('/api/onboarding/propose',b.session,b.context,{expected_version:0});assert.equal(correct.status,200);
  assert.equal((await call('/api/onboarding',b.session,b.context)).status,200);
  const customer=await login('customer-b',b.session);
  assert.equal((await call('/api/onboarding/propose',customer.session,customer.context,{expected_version:0})).status,403);
  assert.equal((await call('/api/dashboard',customer.session)).status,200); // documented fixture HTTP compatibility
  assert.equal((await call('/api/logout',customer.session,customer.context,{})).status,200);
 }finally{await p.close()}
});
