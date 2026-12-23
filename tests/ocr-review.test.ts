import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPortal} from '../src/portal.ts';
import {createOCRReviewQueue} from '../src/ocr-review.ts';
import {makeFixtureScan,prepareScan,getScanImage,fixtureReviewerDecisions} from '../src/ocr-import.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',actor='PORTAL_ADMIN_A';
async function setup(){
 const p=createPortal();await new Promise<void>(resolve=>p.server.listen(0,'127.0.0.1',resolve));const a=p.server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
 async function call(path:string,cookie='',payload?:unknown,origin=base){
  const headers:Record<string,string>={};if(cookie)headers.Cookie=cookie;if(payload!==undefined){headers.Origin=origin;headers['Content-Type']='application/json'}
  return fetch(base+path,{method:payload===undefined?'GET':'POST',headers,...(payload===undefined?{}:{body:JSON.stringify(payload)})})
 }
 async function login(persona:string,old=''){const r=await call('/api/session',old,{persona});assert.equal(r.status,200);return r.headers.get('set-cookie')!.split(';')[0]}
 async function json(path:string,cookie='',payload?:unknown){const r=await call(path,cookie,payload);return {status:r.status,body:await r.json()}}
 return {...p,base,call,login,json};
}
const query=(p:any)=>'?dataset='+p.dataset+'&digest='+p.review_digest;
test('W17 actual normalized raster equals OCR receipt; mutated receipt or source rejected',()=>{
 const p=prepareScan(makeFixtureScan('exception','invoices')),image=getScanImage(p);
 assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(createHash('sha256').update(image).digest('hex'),p.receipt.image_sha);
 assert.throws(()=>getScanImage({...p,receipt:{...p.receipt,width:1}}),/OCR_IMAGE_SCOPE_OR_DIGEST/);
 const altered=Buffer.from(p.source.bytes);altered[0]^=1;assert.throws(()=>getScanImage({...p,source:{...p.source,bytes:altered}}),/OCR_IMAGE_SCOPE_OR_DIGEST/);
});
test('W17 authenticated queue contains only own status; source raster and field detail admin only',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),c=await p.login('customer-a');
  assert.equal((await p.call('/api/ocr/queue')).status,401);
  const opened=await p.json('/api/ocr/prepare',a,{dataset:'invoices'});assert.equal(opened.status,200);const doc=opened.body;
  assert.equal(doc.receipt.tenant,A);assert.equal(doc.status,'awaiting_review');assert.equal(doc.receipt.fields.length,10);
  assert.equal((await p.json('/api/ocr/prepare',a,{dataset:'invoices'})).body.review_digest,doc.review_digest);
  const image=await p.call('/api/ocr/image'+query(doc),a);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.equal(image.headers.get('cache-control'),'no-store');assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'),doc.receipt.image_sha);
  for(const path of ['/api/ocr/image','/api/ocr/document']){
   assert.equal((await p.call(path+query(doc),c)).status,403);assert.equal((await p.call(path+query(doc),b)).status,404);
   assert.equal((await p.call(path+query(doc)+'&tenant='+B,a)).status,400);
  }
  assert.equal((await p.json('/api/ocr/document'+query(doc),a)).body.review_digest,doc.review_digest);
  const q=(await p.json('/api/ocr/queue',c)).body;assert.deepEqual(q.documents[0],{dataset:'invoices',status:'awaiting_review',field_count:10});assert.ok(q.documents.every((d:any)=>Object.keys(d).length===3));
  assert.equal((await p.json('/api/ocr/queue',b)).body.documents[0].status,'waiting_to_extract');
  const second=(await p.json('/api/ocr/prepare',b,{dataset:'invoices'})).body;
  assert.equal(second.receipt.tenant,B);assert.notEqual(second.review_digest,doc.review_digest);
  assert.equal((await p.call('/api/ocr/image'+query(doc),b)).status,404);
 }finally{await p.close()}
});
test('W17 full explicit OCR approval, correction reason, replay and no canonical or report changes',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),before=(await p.json('/api/dashboard',c)).body;
  const doc=(await p.json('/api/ocr/prepare',a,{dataset:'invoices'})).body;
  const decisions=fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception','invoices')));
  const payload={dataset:doc.dataset,digest:doc.review_digest,decisions};
  assert.equal((await p.json('/api/ocr/review',c,payload)).status,403);
  assert.equal((await p.json('/api/ocr/review',a,{...payload,decisions:decisions.slice(1)})).status,400);
  assert.equal((await p.json('/api/ocr/review',a,{...payload,decisions:decisions.map((d,i)=>i===0?{...d,verified_against_image:false}:d)})).status,422);
  const reasonIndex=decisions.findIndex(d=>d.reason);assert.ok(reasonIndex>=0);
  assert.equal((await p.json('/api/ocr/review',a,{...payload,decisions:decisions.map((d,i)=>i===reasonIndex?{...d,reason:''}:d)})).body.error,'OCR_CORRECTION_REASON_REQUIRED');
  assert.equal((await p.json('/api/ocr/review',a,{...payload,digest:'0'.repeat(64)})).status,404);
  assert.equal((await p.json('/api/ocr/queue',c)).body.documents[0].status,'awaiting_review');
  const result=await p.json('/api/ocr/review',a,payload);assert.equal(result.status,200);assert.equal(result.body.status,'verified_sample');assert.equal(result.body.actor,actor);assert.equal(result.body.approval.reviewer,'ALICE');assert.equal(result.body.approval.image_sha,doc.receipt.image_sha);assert.match(result.body.approval_digest,/^[a-f0-9]{64}$/);
  assert.equal((await p.json('/api/ocr/review',a,{...payload,decisions:[...decisions].reverse()})).body.duplicate,true);
  assert.equal((await p.json('/api/ocr/review',a,{...payload,decisions:decisions.map((d,i)=>i===0?{...d,reason:'Changed after first approval'}:d)})).status,409);
  assert.equal((await p.json('/api/ocr/return',a,{dataset:doc.dataset,digest:doc.review_digest,reason:'Another scan needed'})).status,409);
  assert.equal((await p.json('/api/ocr/queue',c)).body.documents[0].status,'verified_sample');
  assert.deepEqual((await p.json('/api/dashboard',c)).body,before);
  assert.equal(p.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,32);
 }finally{await p.close()}
});
test('W17 replacement reason mandatory, final status and no approval afterward',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),doc=(await p.json('/api/ocr/prepare',a,{dataset:'receipts'})).body;
  const payload={dataset:doc.dataset,digest:doc.review_digest,reason:'Unreadable receiving quantity'};
  assert.equal((await p.json('/api/ocr/return',a,{...payload,reason:'short'})).status,400);
  const result=await p.json('/api/ocr/return',a,payload);assert.equal(result.body.status,'needs_replacement');assert.equal(result.body.return_reason,payload.reason);
  assert.equal((await p.json('/api/ocr/return',a,payload)).body.duplicate,true);
  assert.equal((await p.json('/api/ocr/return',a,{...payload,reason:'Different replacement reason'})).status,409);
  const decisions=fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception','receipts')));
  assert.equal((await p.json('/api/ocr/review',a,{dataset:doc.dataset,digest:doc.review_digest,decisions})).status,409);
  assert.equal((await p.json('/api/ocr/prepare',a,{dataset:'receipts'})).body.status,'needs_replacement');
 }finally{await p.close()}
});
test('W17 missing OCR evidence cannot be filled by a reviewer even with correct fixture oracle',()=>{
 const q=createOCRReviewQueue((name,dataset)=>makeFixtureScan(name,dataset,'received_qty'));
 const doc=q.prepare(A,actor,'receipts');assert.equal(doc.receipt.fields.find(f=>f.field==='received_qty')?.state,'missing_evidence');
 const p=prepareScan(makeFixtureScan('exception','receipts','received_qty'));
 const decisions=fixtureReviewerDecisions('exception',p);assert.throws(()=>q.verify(A,actor,'receipts',doc.review_digest,decisions),/OCR_MISSING_SOURCE_RESCAN_REQUIRED/);
 assert.equal(q.requestReplacement(A,actor,'receipts',doc.review_digest,'Missing source quantity').status,'needs_replacement');
});
test('W17 reject unknown payloads, external origin, invalid datasets, large bodies and revoked sessions',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');
  assert.equal((await p.json('/api/ocr/prepare',c,{dataset:'invoices'})).status,403);
  assert.equal((await p.json('/api/ocr/prepare',a,{dataset:'invoices',tenant:B})).status,400);
  assert.equal((await p.json('/api/ocr/prepare',a,{dataset:'../fixtures'})).status,404);
  assert.equal((await p.call('/api/ocr/prepare',a,{dataset:'invoices'},'https://evil.example')).status,403);
  assert.equal((await p.call('/api/ocr/review',a,{dataset:'invoices',digest:'x',decisions:'a'.repeat(8192)})).status,413);
  assert.equal((await p.call('/api/ocr/prepare',a,{dataset:'x'.repeat(2048)})).status,413);
  await p.login('customer-b',a);assert.equal((await p.call('/api/ocr/queue',a)).status,401);
  assert.equal((await p.call('/api/ocr/review',a,{})).status,401);
 }finally{await p.close()}
});
test('W17 queue instance is isolated and does not retain state across server restarts',()=>{
 const q=createOCRReviewQueue();assert.equal(q.prepare(A,actor,'customs').status,'awaiting_review');assert.throws(()=>q.prepare(A,'PORTAL_ADMIN_B','customs'),/OCR_SCOPE_DENIED/);
 assert.equal(createOCRReviewQueue().queue(A).documents[2].status,'waiting_to_extract');
});
