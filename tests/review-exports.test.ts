import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
import {OCR_DATASETS,prepareScan,makeFixtureScan,fixtureReviewerDecisions} from '../src/ocr-import.ts';
import {storedZip} from '../src/stored-zip.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',date='2026-12-23',hash=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
async function setup(preload=true,dir?:string){
 const p=createPortal(preload,dir);await new Promise<void>(r=>p.server.listen(0,'127.0.0.1',r));const addr=p.server.address();assert.ok(addr&&typeof addr!=='string');const base='http://127.0.0.1:'+addr.port;
 async function request(path:string,cookie='',body?:unknown,origin=base){const headers:Record<string,string>={Cookie:cookie};if(body!==undefined){headers['Content-Type']='application/json';headers.Origin=origin}return fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})})}
 async function call(path:string,cookie='',body?:unknown,origin=base){const r=await request(path,cookie,body,origin);return {status:r.status,json:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 async function login(persona:string){const r=await call('/api/session','',{persona});assert.equal(r.status,200);return r.cookie!}
 const preview=async(c:string)=>(await call('/api/review-exports/preview',c)).json;
 const release=(c:string,v:any)=>call('/api/review-exports/release',c,{publication_id:v.snapshot.publication_id,approval_sha256:v.approval_sha256});
 const list=async(c:string)=>(await call('/api/review-exports',c)).json.exports;
 return {...p,request,call,login,preview,release,list};
}
type Portal=Awaited<ReturnType<typeof setup>>;
const keys=(x:any):string[]=>x&&typeof x==='object'?Array.isArray(x)?x.flatMap(keys):Object.entries(x).flatMap(([k,v])=>[k,...keys(v)]):[];
const disallowed=['tenant_id','released_by','actor_id','reviewer_id','row_key','source_id','body_sha256','observed','components','payload','original_sha','image_sha','approval_sha256','refs_json','receipt_json','notification_id','snapshot_json'];
test('W21 draft preview is admin-only; released A and B reports expose ten-layer scoped redacted evidence and exact sample counts',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),b=await p.login('admin-b'),c=await p.login('customer-a'),d=await p.login('customer-b');
  assert.equal((await p.call('/api/review-exports')).status,401);
  assert.equal((await p.call('/api/review-exports/preview',c)).status,403);
  assert.deepEqual(await p.list(c),[]);assert.deepEqual(await p.list(d),[]);
  const v=await p.preview(a),w=await p.preview(b);
  assert.equal(v.ready,true);assert.equal(v.snapshot.layers.length,10);assert.equal(v.snapshot.runs.length,4);assert.equal(v.snapshot.sources.length,16);
  assert.deepEqual(v.snapshot.summary,{candidate_count:9,high_priority:5,reviewed:0,awaiting_review:9});assert.equal(w.snapshot.summary.candidate_count,0);
  assert.equal(v.snapshot.landed_costs[0].total_minor,'2311000');assert.equal(w.snapshot.landed_costs[0].total_minor,'1656000');
  for(const x of [v.snapshot,w.snapshot]){assert.ok(keys(x).every(k=>!disallowed.includes(k)));assert.ok(x.findings.every(f=>f.evidence.every(e=>Object.keys(e).sort().join(',')==='dataset,revision,source_row,source_sha256')))}
  const before=p.db.prepare('SELECT count(*) AS n FROM review_exports').get()?.n;
  assert.equal((await p.release(c,v)).status,403);assert.equal((await p.release(b,v)).status,409);
  assert.equal((await p.call('/api/review-exports/release',a,{publication_id:v.snapshot.publication_id,approval_sha256:v.approval_sha256,raw:'x'})).status,400);
  assert.equal((await p.call('/api/review-exports/release',a,{publication_id:v.snapshot.publication_id,approval_sha256:v.approval_sha256},'https://example.invalid')).status,403);
  assert.equal(p.db.prepare('SELECT count(*) AS n FROM review_exports').get()?.n,before);
  const r=await p.release(a,v),s=await p.release(b,w);assert.equal(r.status,200);assert.equal(s.status,200);
  assert.equal((await p.release(a,v)).json.duplicate,true);
  const report=(await p.call('/api/review-exports/item?id='+r.json.id,c)).json;assert.deepEqual(report.snapshot,v.snapshot);assert.equal(report.snapshot_sha256,hash(JSON.stringify(report.snapshot)));
  assert.equal((await p.call('/api/review-exports/item?id='+r.json.id,d)).status,404);assert.equal((await p.call('/api/review-exports/item?id='+s.json.id,c)).status,404);
  assert.equal((await p.list(c)).length,1);assert.equal((await p.list(d)).length,1);assert.equal((await p.list(d))[0].summary.candidate_count,0);
  assert.equal((await p.call('/api/review-exports/item?id='+r.json.id+'&id='+r.json.id,c)).status,400);
  assert.equal((await p.call('/api/review-exports?tenant_id='+B,c)).status,400);
 }finally{await p.close()}
});
test('W21 downloadable HTML, exact JSON and interoperable ZIP checksums; customer acknowledgment is scoped and idempotent',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),d=await p.login('customer-b'),v=await p.preview(a),r=(await p.release(a,v)).json;
  const path='/api/review-exports/download?id='+r.id+'&format=';
  const j=await p.request(path+'json',c),h=await p.request(path+'html',c),z=await p.request(path+'zip',c);
  assert.equal(j.status,200);assert.equal(h.status,200);assert.equal(z.status,200);
  assert.match(j.headers.get('content-type')??'',/application\/json/);assert.match(h.headers.get('content-disposition')??'',/attachment; filename="importclose-review-\d+\.html"/);assert.match(z.headers.get('content-type')??'',/application\/zip/);
  assert.equal(z.headers.get('cache-control'),'no-store');assert.equal(z.headers.get('x-content-type-options'),'nosniff');
  const json=Buffer.from(await j.arrayBuffer()),html=Buffer.from(await h.arrayBuffer()),zip=Buffer.from(await z.arrayBuffer());
  assert.equal(hash(json),r.snapshot_sha256);assert.deepEqual(JSON.parse(json.toString()),v.snapshot);
  assert.match(html.toString(),/Ten service layers/);assert.match(html.toString(),/CAD 23110\.00/);assert.match(html.toString(),/not confirmed errors/);assert.ok(!html.toString().includes('<script'));assert.ok(!html.toString().includes('PORTAL_ADMIN_A'));
  const proof=spawnSync('python3',['-c',`import io,sys,zipfile,hashlib,json
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
assert z.namelist()==['report.html','evidence.json','checksums.sha256']
for line in z.read('checksums.sha256').decode().splitlines():
 h,n=line.split('  '); assert hashlib.sha256(z.read(n)).hexdigest()==h
print(json.dumps({n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()}))`],{input:zip,encoding:'utf8'});
  assert.equal(proof.status,0,proof.stderr);const checksums=JSON.parse(proof.stdout);assert.equal(checksums['report.html'],hash(html));assert.equal(checksums['evidence.json'],hash(json));assert.deepEqual(Buffer.from(await (await p.request(path+'zip',a)).arrayBuffer()),zip);
  assert.equal((await p.request(path+'zip',d)).status,404);assert.equal((await p.request(path+'csv',c)).status,400);assert.equal((await p.request(path+'zip&format=json',c)).status,400);
  assert.throws(()=>storedZip([['../raw.txt',Buffer.from('x')]]),/entry name/);assert.throws(()=>storedZip([['x',Buffer.from('a')],['x',Buffer.from('b')]]),/entry name/);
  const body={export_id:r.id,snapshot_sha256:r.snapshot_sha256};
  assert.equal((await p.call('/api/review-exports/ack',a,body)).status,403);assert.equal((await p.call('/api/review-exports/ack',d,body)).status,404);
  assert.equal((await p.call('/api/review-exports/ack',c,{...body,snapshot_sha256:'0'.repeat(64)})).status,409);
  assert.equal((await p.call('/api/review-exports/ack',c,body)).json.duplicate,false);assert.equal((await p.call('/api/review-exports/ack',c,body)).json.duplicate,true);
  assert.equal((await p.list(a))[0].acknowledged,true);assert.equal((await p.list(c))[0].acknowledged,true);
  assert.equal(p.db.prepare('SELECT count(*) n FROM review_export_receipts').get()?.n,1);
  assert.deepEqual(Buffer.from(await (await p.request(path+'zip',c)).arrayBuffer()),zip);
 }finally{await p.close()}
});
test('W21 immutable reviewed-state snapshots, stale preview rejection and atomic release rollback',async()=>{
 const p=await setup();try{
  const a=await p.login('admin-a'),c=await p.login('customer-a'),v=await p.preview(a),r=(await p.release(a,v)).json;
  const task=(await p.call('/api/exceptions',a)).json.tasks[0];
  assert.equal((await p.call('/api/exceptions/state',a,{issue_id:task.issue_id,expected_version:task.version,state:'in_review'})).status,200);
  assert.equal((await p.call('/api/exceptions/state',a,{issue_id:task.issue_id,expected_version:task.version+1,state:'reviewed'})).status,200);
  assert.equal((await p.release(a,v)).status,409);const w=await p.preview(a);assert.equal(w.snapshot.summary.reviewed,1);assert.notEqual(v.approval_sha256,w.approval_sha256);
  p.db.exec("CREATE TRIGGER inject_release_failure BEFORE INSERT ON audit_events WHEN NEW.operation='fixture_review_export_released' BEGIN SELECT RAISE(ABORT,'sample failure'); END");
  assert.equal((await p.release(a,w)).status,500);assert.equal((await p.list(c)).length,1);
  p.db.exec('DROP TRIGGER inject_release_failure');
  const r2=(await p.release(a,w)).json;assert.notEqual(r2.id,r.id);
  const list=await p.list(c);assert.deepEqual(list.map(r=>[r.current,r.summary.reviewed]),[[true,1],[false,0]]);
  assert.deepEqual((await p.call('/api/review-exports/item?id='+r.id,c)).json.snapshot,v.snapshot);
  assert.throws(()=>p.db.prepare('UPDATE review_exports SET snapshot_sha=? WHERE id=?').run('0'.repeat(64),r.id),/append only/);
  assert.throws(()=>p.db.prepare('DELETE FROM review_exports WHERE id=?').run(r.id),/append only/);
  const fresh=await p.preview(a);assert.equal((await p.call('/api/reconcile',a,{as_of:'2026-12-24'})).status,200);assert.equal((await p.release(a,fresh)).status,409);assert.ok((await p.list(c)).every(r=>!r.current));
  assert.equal((await p.call('/api/review-exports/item?id='+r2.id,c)).json.snapshot.summary.reviewed,1);
 }finally{await p.close()}
});
test('W21 real synthetic OCR correction changes approved evidence package without rewriting published historical package',async()=>{
 const p=await setup(false);try{
  let a=await p.login('admin-a');const c=await p.login('customer-a');
  assert.deepEqual(await p.preview(a),{fixture_only:true,ready:false});
  const digests=new Map<string,string>();
  async function verify(dataset:typeof OCR_DATASETS[number],version=1){
   const d=await p.call('/api/ocr/prepare',a,{dataset});assert.equal(d.status,200);
   const prev=prepareScan(makeFixtureScan('exception',dataset,undefined,version));
   const v=await p.call('/api/ocr/review',a,{dataset,digest:d.json.review_digest,decisions:fixtureReviewerDecisions('exception',prev,version)});assert.equal(v.status,200);
   digests.set(dataset,d.json.review_digest);
  }
  for(const ds of OCR_DATASETS)await verify(ds);
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.candidate_count,9);
  const before=await p.preview(a),r=(await p.release(a,before)).json,path='/api/review-exports/download?id='+r.id+'&format=zip',zip=Buffer.from(await (await p.request(path,c)).arrayBuffer());
  for(const ds of OCR_DATASETS){assert.equal((await p.call('/api/ocr/replace',a,{dataset:ds,digest:digests.get(ds),reason:'Controlled sample amendment'})).status,200);await verify(ds,2)}
  await p.call('/api/logout',a,{});a=await p.login('admin-a');
  assert.equal((await p.call('/api/ocr/import',a,{as_of:date})).json.candidate_count,7);
  assert.equal((await p.release(a,before)).status,409);
  const after=await p.preview(a);assert.equal(after.snapshot.summary.candidate_count,7);assert.equal(after.snapshot.landed_costs[0].accepted_qty,'965');assert.notDeepEqual(after.snapshot.sources,before.snapshot.sources);
  assert.equal(after.snapshot.findings.some(f=>f.rule_code==='PO-01'),false);
  assert.equal((await p.release(a,after)).status,200);
  assert.deepEqual(Buffer.from(await (await p.request(path,c)).arrayBuffer()),zip);assert.deepEqual((await p.call('/api/review-exports/item?id='+r.id,c)).json.snapshot,before.snapshot);
  validateFixtureStorage(p.db);
 }finally{await p.close()}
});
test('W21 backup, restore, prior v10 upgrade and tamper rejection',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ic-review-export-'));let p:Portal|undefined;
 try{
  p=await setup(true,join(dir,'store'));let a=await p.login('admin-a');
  // Simulate the old v10 schema; upgrade must not auto-release old reports.
  p.db.exec('DROP TABLE controlled_job_scopes; DROP TABLE controlled_portal_mode; DROP TABLE pilot_scope_events; DROP TABLE evidence_request_events; DROP TABLE evidence_requests; DROP TABLE onboarding_events; DROP TABLE reconcile_job_events; DROP TABLE reconcile_jobs; DROP TABLE reconcile_job_schedules; DROP TABLE review_export_receipts; DROP TABLE review_exports; PRAGMA user_version=10');
  await p.close();p=undefined;
  p=await setup(true,join(dir,'store'));a=await p.login('admin-a');assert.equal(p.db.prepare('PRAGMA user_version').get()?.user_version,17);assert.equal((await p.list(a)).length,0);
  let c=await p.login('customer-a');const v=await p.preview(a),r=(await p.release(a,v)).json,id=r.id;assert.equal((await p.call('/api/review-exports/ack',c,{export_id:id,snapshot_sha256:r.snapshot_sha256})).status,200);
  const path='/api/review-exports/download?id='+id+'&format=zip',original=Buffer.from(await (await p.request(path,c)).arrayBuffer()),list=await p.list(c);validateFixtureStorage(p.db);
  await backupFixtureDatabase(p.db,join(dir,'backup'));await p.close();p=undefined;
  restoreFixtureDatabase(join(dir,'backup'),join(dir,'restored'));p=await setup(true,join(dir,'restored'));
  assert.equal((await p.request(path,c)).status,401);c=await p.login('customer-a');assert.deepEqual(await p.list(c),list);assert.deepEqual(Buffer.from(await (await p.request(path,c)).arrayBuffer()),original);
  assert.throws(()=>p.db.exec('DELETE FROM review_export_receipts'),/append only/);
  p.db.exec("DROP TRIGGER review_export_no_update; UPDATE review_exports SET snapshot_json=json_set(snapshot_json,'$.notice','tampered')");
  assert.equal((await p.request(path,c)).status,422);assert.throws(()=>validateFixtureStorage(p!.db),/EXPORT_INTEGRITY_MISMATCH/);
 }finally{if(p)await p.close();rmSync(dir,{recursive:true,force:true})}
});
