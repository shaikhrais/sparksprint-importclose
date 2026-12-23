import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,writeFileSync,readFileSync,chmodSync,mkdirSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createPortal} from '../src/portal.ts';
import {backupFixtureDatabase,restoreFixtureDatabase,openFixtureDatabase,validateFixtureStorage} from '../src/fixture-storage.ts';
async function start(p:ReturnType<typeof createPortal>){
 await new Promise<void>(resolve=>p.server.listen(0,'127.0.0.1',resolve));const a=p.server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
 const post=async(path:string,body:unknown,cookie='')=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie},body:JSON.stringify(body)});
 const login=async(persona:string)=>{const r=await post('/api/session',{persona});assert.equal(r.status,200);return r.headers.get('set-cookie')!.split(';')[0]};
 const get=async(path:string,cookie:string)=>fetch(base+path,{headers:{Cookie:cookie}});
 return {...p,base,post,login,get};
}
const dir=()=>mkdtempSync(join(tmpdir(),'ic-w10-'));
test('persistent synthetic portal reopens exact publications and review records, but sessions expire on restart',async()=>{
 const root=dir();let p=await start(createPortal(true,root));try{
  const a=await p.login('admin-a');await p.post('/api/reconcile',{as_of:'2026-12-24'},a);const old=await (await p.get('/api/dashboard',a)).json(),f=old.reports[0].findings[0];
  assert.equal((await p.post('/api/review',{run_id:old.reports[0].run_id,issue_id:f.issue_id,state:'needs_evidence'},a)).status,200);
  const annotated=await (await p.get('/api/dashboard',a)).json();
  await p.close();p=await start(createPortal(true,root));
  assert.equal((await p.get('/api/dashboard',a)).status,401);
  const b=await p.login('customer-a'),fresh=await (await p.get('/api/dashboard',b)).json();assert.equal(fresh.as_of,'2026-12-24');assert.deepEqual(fresh.reports,annotated.reports);assert.deepEqual(fresh.reviews,annotated.reviews);assert.equal(statSync(join(root,'portal.sqlite')).mode&0o777,0o600);
  assert.throws(()=>p.db.exec('DELETE FROM portal_publications'));assert.throws(()=>p.db.exec('UPDATE portal_publications SET as_of=\'2000-01-01\''));
 }finally{await p.close();rmSync(root,{recursive:true,force:true})}
});
test('backup and restore preserve all source rows, immutable reports and review history in fresh private store',async()=>{
 const root=dir(),src=join(root,'source'),backupDir=join(root,'backup'),restoredDir=join(root,'restore');const p=await start(createPortal(true,src));
 try{
  const a=await p.login('admin-a'),d=await(await p.get('/api/dashboard',a)).json(),run=d.reports[0],f=run.findings[0];await p.post('/api/review',{run_id:run.run_id,issue_id:f.issue_id,state:'reviewed'},a);
  const digest=await backupFixtureDatabase(p.db,backupDir);assert.match(digest,/^[a-f0-9]{64}$/);assert.equal(statSync(join(backupDir,'backup.sqlite')).mode&0o777,0o600);
  assert.equal(restoreFixtureDatabase(backupDir,restoredDir),digest);
  const original=await(await p.get('/api/dashboard',a)).json(),q=await start(createPortal(true,restoredDir));
  try{const b=await q.login('admin-a'),restored=await(await q.get('/api/dashboard',b)).json();assert.deepEqual(restored,original);assert.equal(q.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,32);assert.equal(q.db.prepare('SELECT count(*) n FROM portal_publications').get()?.n,2);assert.equal((await q.get('/api/dashboard',a)).status,401)}finally{await q.close()}
  assert.throws(()=>restoreFixtureDatabase(backupDir,restoredDir));await assert.rejects(backupFixtureDatabase(p.db,backupDir));
 }finally{await p.close();rmSync(root,{recursive:true,force:true})}
});
test('tampered backup digest rejected without creating a target database',async()=>{
 const root=dir(),p=createPortal();try{const b=join(root,'backup');await backupFixtureDatabase(p.db,b);const file=join(b,'backup.sqlite');const bytes=readFileSync(file);bytes[bytes.length-1]^=1;writeFileSync(file,bytes);assert.throws(()=>restoreFixtureDatabase(b,join(root,'target')),/digest mismatch/)}finally{p.db.close();rmSync(root,{recursive:true,force:true})}
});
test('fixture storage rejects other database unchanged, public permissions and symlink paths',()=>{
 const root=dir();try{
  const unrelated=new DatabaseSync(join(root,'portal.sqlite'));unrelated.exec('CREATE TABLE unrelated(x TEXT);INSERT INTO unrelated VALUES(\'keep\')');unrelated.close();chmodSync(join(root,'portal.sqlite'),0o600);const original=readFileSync(join(root,'portal.sqlite'));assert.throws(()=>openFixtureDatabase(root));assert.deepEqual(readFileSync(join(root,'portal.sqlite')),original);
  const publicDir=join(root,'public');mkdirSync(publicDir,{mode:0o755});assert.throws(()=>openFixtureDatabase(publicDir),/private/);
  const link=join(root,'link');symlinkSync(root,link);assert.throws(()=>openFixtureDatabase(link),/Symlinked/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('stored source content and canonical fixture tampering are rejected before persistent reopening',()=>{
 const root=dir();const p=createPortal(true,root);p.db.prepare("UPDATE canonical_rows SET body=json_set(body,'$.name','different') WHERE dataset='suppliers' AND tenant_id='TENANT-DEMO-A'").run();p.db.close();
 try{assert.throws(()=>createPortal(true,root),/Canonical fixture differs/)}finally{rmSync(root,{recursive:true,force:true})}
 const q=createPortal();try{const row=q.db.prepare("SELECT payload FROM source_uploads WHERE dataset='suppliers' AND tenant_id='TENANT-DEMO-A'").get()!;const altered=Buffer.from(row.payload as Uint8Array);altered[0]^=1;q.db.prepare("UPDATE source_uploads SET payload=? WHERE dataset='suppliers' AND tenant_id='TENANT-DEMO-A'").run(altered);assert.throws(()=>validateFixtureStorage(q.db),/Unapproved source/)}finally{q.db.close()}
});
test('publication schema rejects cross-tenant, wrong-group and mismatched-date report IDs',()=>{
 const p=createPortal();try{const a=p.db.prepare("SELECT * FROM portal_publications WHERE tenant_id='TENANT-DEMO-A'").get()!,b=p.db.prepare("SELECT * FROM portal_publications WHERE tenant_id='TENANT-DEMO-B'").get()!;
 const insert=p.db.prepare('INSERT INTO portal_publications(tenant_id,as_of,procurement_id,operations_id,customs_finance_id,cost_audit_id,published_by,created_ms) VALUES(?,?,?,?,?,?,?,?)');
 assert.throws(()=>insert.run(a.tenant_id,a.as_of,b.procurement_id,a.operations_id,a.customs_finance_id,a.cost_audit_id,a.published_by,0));
 assert.throws(()=>insert.run(a.tenant_id,a.as_of,a.operations_id,a.procurement_id,a.customs_finance_id,a.cost_audit_id,a.published_by,0));
 assert.throws(()=>insert.run(a.tenant_id,'2000-01-01',a.procurement_id,a.operations_id,a.customs_finance_id,a.cost_audit_id,a.published_by,0));
 }finally{p.db.close()}
});
test('repeated review state and report publication do not create duplicate records',async()=>{
 const p=await start(createPortal());try{
  const a=await p.login('admin-a'),d=await(await p.get('/api/dashboard',a)).json(),r=d.reports[0],f=r.findings[0],body={run_id:r.run_id,issue_id:f.issue_id,state:'reviewed'};
  assert.equal((await p.post('/api/review',body,a)).status,200);assert.equal((await(await p.post('/api/review',body,a)).json()).duplicate,true);assert.equal(p.db.prepare('SELECT count(*) n FROM finding_reviews').get()?.n,1);
  assert.equal((await p.post('/api/reconcile',{as_of:d.as_of},a)).status,200);assert.equal(p.db.prepare('SELECT count(*) n FROM portal_publications').get()?.n,2);
 }finally{await p.close()}
});
test('bounded login, scoped expensive operations, read-rate limits, and Retry-After',async()=>{
 const p=await start(createPortal());try{
  const a=await p.login('admin-a');for(let i=0;i<20;i++)assert.equal((await p.post('/api/reconcile',{as_of:'2026-12-23'},a)).status,200);
  const denied=await p.post('/api/reconcile',{as_of:'2026-12-23'},a);assert.equal(denied.status,429);assert.equal(denied.headers.get('retry-after'),'60');
  const b=await p.login('customer-b');for(let i=0;i<120;i++)assert.equal((await p.get('/api/dashboard',b)).status,200);assert.equal((await p.get('/api/dashboard',b)).status,429);
  for(let i=0;i<28;i++){const r=await p.post('/api/session',{persona:'invalid'});assert.equal(r.status,400)}assert.equal((await p.post('/api/session',{persona:'admin-b'})).status,429);
 }finally{await p.close()}
});
test('oversized declared and chunked bodies return 413 without staging data; duplicate cookie rejected',async()=>{
 const p=await start(createPortal(false));try{
  const cookie=await p.login('admin-a');assert.equal((await p.post('/api/stage',{data:'x'.repeat(3000)},cookie)).status,413);
  const code=await new Promise<number|undefined>((resolve,reject)=>{const r=request(p.base+'/api/stage',{method:'POST',headers:{Origin:p.base,Cookie:cookie,'Content-Type':'application/json','Transfer-Encoding':'chunked'}},res=>{res.resume();resolve(res.statusCode)});r.on('error',reject);r.write('{"data":"');r.write('x'.repeat(3000));r.end('"}')});assert.equal(code,413);
  assert.equal((await p.get('/api/dashboard',cookie+'; '+cookie)).status,401);assert.equal(p.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,0);
 }finally{await p.close()}
});
test('production mode is explicitly blocked; no environment override to access a live system',()=>{
 const prev=process.env.NODE_ENV;process.env.NODE_ENV='production';try{assert.throws(()=>createPortal(),/cannot start in production/)}finally{if(prev===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=prev}
});
test('logout during a partially sent administrative request prevents mutations',async()=>{
 const p=await start(createPortal(false));try{
  const cookie=await p.login('admin-a');
  const response=new Promise<number|undefined>((resolve,reject)=>{
   const r=request(p.base+'/api/stage',{method:'POST',headers:{Origin:p.base,Cookie:cookie,'Content-Type':'application/json','Transfer-Encoding':'chunked'}},res=>{res.resume();resolve(res.statusCode)});
   r.on('error',reject);r.write('{');
   setTimeout(()=>{p.post('/api/logout',{},cookie).then(res=>{assert.equal(res.status,200);r.end('}')}).catch(reject)},30);
  });
  assert.equal(await response,401);assert.equal(p.db.prepare('SELECT count(*) n FROM source_uploads').get()?.n,0);
 }finally{await p.close()}
});
