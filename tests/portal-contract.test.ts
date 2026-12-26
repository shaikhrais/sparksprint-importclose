import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createPortal} from '../src/portal.ts';
import {openApiDocument,PORTAL_ROUTES} from '../src/portal-contract.ts';
const spec=openApiDocument();
const successful=new Set<string>();
function validate(s:any,value:any,label:string){
 if(s.$ref){validate(spec.components.schemas[s.$ref.split('/').at(-1)],value,label);return}
 if(s.anyOf){assert.ok(s.anyOf.some((i:any)=>{try{validate(i,value,label);return true}catch{return false}}),label);return}
 if(s.const!==undefined)assert.equal(value,s.const,label);
 if(s.enum)assert.ok(s.enum.includes(value),label);
 const kind=value===null?'null':Array.isArray(value)?'array':Number.isInteger(value)?'integer':typeof value;
 if(s.type)assert.ok([s.type].flat().includes(kind),label+' expected '+s.type+' got '+kind);
 if(s.pattern)assert.match(value,new RegExp(s.pattern),label);
 if(s.minimum!==undefined)assert.ok(value>=s.minimum,label);
 if(s.maxItems!==undefined)assert.ok(value.length<=s.maxItems,label);
 if(s.minItems!==undefined)assert.ok(value.length>=s.minItems,label);
 if(kind==='array'&&s.items)value.forEach((v:any,i:number)=>validate(s.items,v,label+'['+i+']'));
 if(kind==='object'){
  for(const k of s.required??[])assert.ok(Object.hasOwn(value,k),label+' missing '+k);
  for(const [k,v] of Object.entries(value)){if(s.properties?.[k])validate(s.properties[k],v,label+'.'+k);else assert.notEqual(s.additionalProperties,false,label+' extra '+k)}
 }
}
async function setup(preload=true,clock={now:Date.parse('2026-12-23T18:00:00Z')}){
 const p=createPortal(preload,undefined,{jobClock:()=>clock.now});await new Promise<void>(resolve=>p.server.listen(0,'127.0.0.1',resolve));const a=p.server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
 async function call(path:string,method='GET',data:unknown={},cookie='',origin=base){
  const headers:Record<string,string>={};if(cookie)headers.Cookie=cookie;if(method==='POST'){headers.Origin=origin;headers['Content-Type']='application/json'}
  const r=await fetch(base+path,{method,headers,...(method==='POST'?{body:JSON.stringify(data)}:{})});const mime=r.headers.get('content-type')?.split(';')[0];const body=mime==='application/json'?await r.json():Buffer.from(await r.arrayBuffer());return {status:r.status,body,mime,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function login(persona:string){const r=await call('/api/session','POST',{persona});assertSuccess('/api/session','POST',r);assert.ok(r.cookie);return r.cookie!}
 function assertSuccess(path:string,method:string,r:Awaited<ReturnType<typeof call>>){
  assert.equal(r.status,200,path+' '+JSON.stringify(r.body));
  const operation:any=spec.paths[path.split('?')[0]][method.toLowerCase()];const schema=operation.responses['200'].content[r.mime!].schema;
  if(r.mime==='application/json')validate(schema,r.body,path);else assert.ok(Buffer.isBuffer(r.body));
  successful.add(method+' '+path.split('?')[0]);
  return r.body;
 }
 async function ok(path:string,method='GET',data:unknown={},cookie=''){return assertSuccess(path,method,await call(path,method,data,cookie))}
 return {...p,call,login,ok,clock};
}
test('checked-in OpenAPI matches generator and independently enumerated portal dispatch',()=>{
 assert.deepEqual(JSON.parse(readFileSync(new URL('../docs/openapi.json',import.meta.url),'utf8')),spec);
 const src=readFileSync(new URL('../src/portal.ts',import.meta.url),'utf8');
 const actual=new Set<string>();
 for(const line of src.split('\n')){const condition=line.match(/if\(method==='(GET|POST)'&&(.*?)(?:\)\{)/);if(condition)for(const m of condition[2].matchAll(/'(\/api\/[a-z0-9/_\-.]+)'/g))actual.add(condition[1]+' '+m[1])}
 const declared=PORTAL_ROUTES.map(r=>r.method+' '+r.path);
 assert.equal(new Set(declared).size,declared.length);assert.deepEqual([...actual].sort(),declared.sort());assert.ok(declared.length>=35);
 const ids=new Set<string>();for(const r of PORTAL_ROUTES){const op:any=spec.paths[r.path][r.method.toLowerCase()];assert.ok(!ids.has(op.operationId));ids.add(op.operationId);assert.equal(op['x-access'],r.access);assert.equal(op.security.length,r.access==='public'?0:1);if(r.method==='POST'){assert.equal(r.body?.additionalProperties,false);assert.ok(r.maxBytes)}}
});
test('all protected API operations deny missing session and inappropriate roles before execution',async()=>{
 const p=await setup();try{
  const admin=await p.login('admin-a'),customer=await p.login('customer-a');
  for(const r of PORTAL_ROUTES){if(r.access==='public')continue;
   const anonymous=await p.call(r.path,r.method);assert.equal(anonymous.status,401,r.path);validate(spec.components.schemas.Error,anonymous.body,r.path);
   if(r.access==='admin'||r.access==='customer'){const denied=await p.call(r.path,r.method,{},r.access==='admin'?customer:admin);assert.equal(denied.status,403,r.path);assert.equal(denied.body.error,r.access==='admin'?'ADMIN_FIXTURE_REQUIRED':'CUSTOMER_FIXTURE_REQUIRED')}
  }
  assert.equal((await p.call('/api/unknown','GET',{},customer)).status,404);
  assert.equal((await p.call('/api/dashboard','PUT',{},admin)).status,404);
  assert.deepEqual(await p.ok('/api/openapi.json'),spec);
 }finally{await p.close()}
});
test('strict query contract rejects missing, duplicate, extra and smuggled keys on all routes',async()=>{
 const p=await setup();try{
  const admin=await p.login('admin-a'),customer=await p.login('customer-a');
  for(const r of PORTAL_ROUTES){
   const cookie=r.access==='customer'?customer:r.access==='public'?'':admin;
   const valid=new URLSearchParams(Object.keys(r.query).map(k=>[k,'1']));
   for(const q of [new URLSearchParams([...valid,['tenant_id','TENANT-DEMO-B']]),...(valid.size?[new URLSearchParams(),new URLSearchParams([...valid,[Object.keys(r.query)[0],'2']])]:[])]){
    const res=await p.call(r.path+'?'+q,r.method,{},cookie);assert.equal(res.status,400,r.path);assert.equal(res.body.error,r.queryError,r.path);
   }
  }
  assert.equal((await p.call('/api/session','POST',{persona:'admin-a'},'','http://wrong.invalid')).status,403);
 }finally{await p.close()}
});
test('successful API samples conform to documented response envelopes and replay contracts',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');
  const dash=await p.ok('/api/dashboard','GET',{},a),customer=await p.ok('/api/dashboard','GET',{},c);assert.equal(customer.sources,undefined);assert.ok(dash.sources);
  const pub=(await p.ok('/api/publications','GET',{},a)).publications[0];
  await p.ok('/api/publication?id='+pub.id,'GET',{},c);
  await p.ok('/api/ocr/queue','GET',{},c);await p.ok('/api/exceptions','GET',{},c);await p.ok('/api/exceptions','GET',{},a);
  const run=dash.reports[0],f=run.findings[0],ids={run_id:run.run_id,issue_id:f.issue_id};
  await p.ok('/api/evidence?'+new URLSearchParams(ids),'GET',{},a);await p.ok('/api/exceptions/history?issue_id='+f.issue_id,'GET',{},a);
  const review={...ids,state:'reviewed'};await p.ok('/api/review','POST',review,a);assert.equal((await p.ok('/api/review','POST',review,a)).duplicate,true);
  const jobs=await p.ok('/api/jobs','GET',{},a),payload={request_id:randomUUID(),mode:'dry_run',as_of:'2026-12-23',due_ms:jobs.server_ms};
  const job=await p.ok('/api/jobs/enqueue','POST',payload,a);assert.equal((await p.ok('/api/jobs/enqueue','POST',payload,a)).duplicate,true);
  assert.equal((await p.call('/api/jobs/enqueue','POST',{...payload,mode:'publish_sample'},a)).status,409);
  await p.ok('/api/jobs/history?id='+job.id,'GET',{},a);await p.ok('/api/jobs/tick','POST',{},a);
  await p.ok('/api/jobs/older?before_id=1','GET',{},a);
  const preview=await p.ok('/api/review-exports/preview','GET',{},a);
  const approved=await p.ok('/api/review-exports/release','POST',{publication_id:pub.id,approval_sha256:preview.approval_sha256},a);
  await p.ok('/api/review-exports','GET',{},c);await p.ok('/api/review-exports/item?id='+approved.id,'GET',{},c);
  for(const format of ['html','json','zip'])await p.ok('/api/review-exports/download?id='+approved.id+'&format='+format,'GET',{},c);
  const ack={export_id:approved.id,snapshot_sha256:approved.snapshot_sha256};await p.ok('/api/review-exports/ack','POST',ack,c);assert.equal((await p.ok('/api/review-exports/ack','POST',ack,c)).duplicate,true);
  await p.ok('/api/logout','POST',{},c);assert.equal((await p.call('/api/dashboard','GET',{},c)).status,401);
 }finally{await p.close()}
});
test('all mutation schemas reject unexpected top-level fields at runtime',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),a2=await p.login('admin-a'),c=await p.login('customer-a');let i=0;
  for(const r of PORTAL_ROUTES.filter(r=>r.method==='POST')){
   const response=await p.call(r.path,'POST',{unexpected:true},r.access==='customer'?c:r.access==='public'?'':++i%2?a:a2);
   assert.equal(response.status,400,r.path);validate(spec.components.schemas.Error,response.body,r.path);
  }
 }finally{await p.close()}
});
test('OCR image, detail, replacement and sample import responses match the contract',async()=>{
 const {makeFixtureScan,prepareScan,fixtureReviewerDecisions}=await import('../src/ocr-import.ts');
 const p=await setup();try{
  const a=await p.login('admin-a');
  const first=await p.ok('/api/ocr/prepare','POST',{dataset:'invoices'},a);
  const q=new URLSearchParams({dataset:'invoices',digest:first.review_digest});
  await p.ok('/api/ocr/document?'+q,'GET',{},a);
  await p.ok('/api/ocr/image?'+q,'GET',{},a);
  await p.ok('/api/ocr/history?dataset=invoices','GET',{},a);
  const returned=await p.ok('/api/ocr/return','POST',{dataset:'invoices',digest:first.review_digest,reason:'Fixture sample replacement needed'},a);
  assert.equal(returned.status,'needs_replacement');
  const amended=await p.ok('/api/ocr/replace','POST',{dataset:'invoices',digest:first.review_digest,reason:'Fixture sample replacement needed'},a);
  assert.equal(amended.document_version,2);
  // Independent fixture OCR oracle; this does not represent actual person approval.
  for(const dataset of ['invoices','receipts','customs'] as const){
   const d=await p.ok('/api/ocr/prepare','POST',{dataset},a);
   const scan=prepareScan(makeFixtureScan('exception',dataset,undefined,d.document_version));
   const decisions=fixtureReviewerDecisions('exception',scan,d.document_version);
   const v=await p.ok('/api/ocr/review','POST',{dataset,digest:d.review_digest,decisions},a);assert.equal(v.status,'verified_sample');
  }
  await p.ok('/api/ocr/import','POST',{as_of:'2026-12-23'},a);
  await p.ok('/api/ocr/import','POST',{as_of:'2026-12-23'},a);
 }finally{await p.close()}
});

test('W03.A onboarding success envelopes match six documented operations',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),initial=await p.ok('/api/onboarding','GET',{},c);
  let q=await p.ok('/api/onboarding/propose','POST',{expected_version:initial.version},a);
  const scope=(v:any)=>({expected_version:v.version,scope_sha256:v.scope_sha256});
  q=await p.ok('/api/onboarding/authorize','POST',{...scope(q),confirm:true},c);
  q=await p.ok('/api/onboarding/accept','POST',{...scope(q),confirm:true},a);
  q=await p.ok('/api/onboarding/intake','POST',scope(q),a);assert.equal(q.intake_verified,true);
  q=await p.ok('/api/onboarding/revoke','POST',scope(q),c);assert.equal(q.state,'revoked');
 }finally{await p.close()}
});
test('W09.A operations response schema and admin-only health projection',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');
  const admin=await p.ok('/api/operations','GET',{},a),customer=await p.ok('/api/operations','GET',{},c);
  assert.ok(admin.health);assert.equal(customer.health,undefined);assert.equal(admin.live_monitoring,false);
 }finally{await p.close()}
});
test('W09.B success envelopes for request, reply, closure and cancellation',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),q=await p.ok('/api/evidence-requests','GET',{},a);
  const x=q.candidates.find((v:any)=>v.datasets.length),payload={issue_id:x.issue_id,expected_version:x.version,dataset:x.datasets[0],kind:'confirm_record'};
  let r=await p.ok('/api/evidence-requests/create','POST',payload,a);
  const key=(v:any)=>({id:v.id,expected_version:v.version});
  r=await p.ok('/api/evidence-requests/respond','POST',{...key(r),response:'matches_sample'},c);
  r=await p.ok('/api/evidence-requests/close','POST',key(r),a);assert.equal(r.state,'closed');
  r=await p.ok('/api/evidence-requests/create','POST',payload,a);
  r=await p.ok('/api/evidence-requests/cancel','POST',key(r),a);assert.equal(r.state,'cancelled');
  assert.equal((await p.ok('/api/evidence-requests','GET',{},c)).candidates.length,0);
 }finally{await p.close()}
});

test('fresh source intake and publication responses match contract, including replay',async()=>{
 const p=await setup(false);try{
  const a=await p.login('admin-a'),stage=await p.ok('/api/stage','POST',{},a);assert.equal(stage.sources.length,16);
  await p.ok('/api/promote','POST',{},a);
  assert.equal((await p.ok('/api/reconcile','POST',{as_of:'2026-12-23'},a)).candidate_count,9);
  assert.equal((await p.ok('/api/reconcile','POST',{as_of:'2026-12-23'},a)).reused,true);
 }finally{await p.close()}
});
test('scheduled, cancelled and retried job responses match contract',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a');
  const schedule={expected_version:0,enabled:true,mode:'dry_run',interval_minutes:60,first_due_ms:p.clock.now+3600000};
  assert.equal((await p.ok('/api/jobs/schedule','POST',schedule,a)).version,1);
  const cancel=await p.ok('/api/jobs/enqueue','POST',{request_id:randomUUID(),mode:'dry_run',as_of:'2026-12-23',due_ms:p.clock.now+60000},a);
  assert.equal((await p.ok('/api/jobs/cancel','POST',{job_id:cancel.id,expected_version:cancel.version},a)).state,'cancelled');
  const job=await p.ok('/api/jobs/enqueue','POST',{request_id:randomUUID(),mode:'publish_sample',as_of:'2026-12-24',due_ms:p.clock.now},a);
  p.db.exec("CREATE TRIGGER inject_contract_publication_failure BEFORE INSERT ON portal_publications BEGIN SELECT RAISE(ABORT,'sample failure'); END");
  const failure=(await p.ok('/api/jobs/tick','POST',{},a)).processed;assert.equal(failure.state,'retry_wait');
  p.db.exec('DROP TRIGGER inject_contract_publication_failure');
  assert.equal((await p.ok('/api/jobs/retry','POST',{job_id:job.id,expected_version:failure.version},a)).available_ms,p.clock.now);
  assert.equal((await p.ok('/api/jobs/tick','POST',{},a)).processed.state,'succeeded');
 }finally{await p.close()}
});
test('exception assignment, state, reminders and receipt responses match contract',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),t=(await p.ok('/api/exceptions','GET',{},a)).tasks[0];
  const owner=t.reviewer_id==='finance'?'audit':'finance',id=t.issue_id;
  const assignment=await p.ok('/api/exceptions/assign','POST',{issue_id:id,expected_version:t.version,reviewer_id:owner},a);
  const state=await p.ok('/api/exceptions/state','POST',{issue_id:id,expected_version:assignment.version,state:'in_review'},a);
  assert.equal(state.state,'in_review');
  await p.ok('/api/exceptions/reminders','POST',{},a);
  const n=(await p.ok('/api/exceptions','GET',{},a)).notifications[0];
  const ack={notification_id:n.id};
  assert.equal((await p.ok('/api/exceptions/ack','POST',ack,a)).acknowledged,true);
  assert.equal((await p.ok('/api/exceptions/ack','POST',ack,a)).duplicate,true);
 }finally{await p.close()}
});
test('fictional scope, quote draft, receipt and withdrawal all conform to their API contracts',async()=>{
 const p=await setup(false);try{
  const a=await p.login('admin-a'),c=await p.login('customer-a');
  assert.equal((await p.ok('/api/pilot-scope','GET',{},c)).state,'not_started');
  const r=await p.ok('/api/pilot-scope/request','POST',{request_id:randomUUID(),expected_version:0,confirm:true,direction:'import',services:['suppliers'],shipments:20,labour_rate_minor:3500},c);assert.equal(r.state,'requested');
  const d=await p.ok('/api/pilot-scope/draft-quote','POST',{request_id:randomUUID(),expected_version:r.version,confirm:true,scope_sha256:r.scope.scope_sha256,setup_minor:25000,monthly_minor:10000},a);assert.equal(d.state,'quote_drafted');
  const q=await p.ok('/api/pilot-scope/acknowledge','POST',{request_id:randomUUID(),expected_version:d.version,confirm:true,quote_sha256:d.quote.quote_sha256},c);assert.equal(q.commercial_commitment,false);
  const w=await p.ok('/api/pilot-scope/withdraw','POST',{request_id:randomUUID(),expected_version:q.version,confirm:true,scope_sha256:q.scope.scope_sha256},c);assert.equal(w.state,'withdrawn');
 }finally{await p.close()}
});
// The full contract suite cannot silently omit an operation or a 200 response envelope.
test.after(()=>assert.deepEqual([...successful].sort(),PORTAL_ROUTES.map(r=>r.method+' '+r.path).sort()));
