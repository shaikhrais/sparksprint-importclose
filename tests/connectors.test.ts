import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SCHEMAS} from '../src/contract.ts';
import {PROVIDERS,DATE,EXPIRY,mockConnector,collectFixtureBatch,connectLive,liveAdmission,RetryableRead} from '../src/connectors.ts';
import {runConnectorRehearsal} from '../src/connector-rehearsal.ts';
test('W12 five mock provider families partition all 16 datasets',()=>{
 const ds=Object.values(PROVIDERS).flat();assert.equal(ds.length,16);assert.deepEqual([...ds].sort(),Object.keys(SCHEMAS).sort());
});
test('W12 live transport and authorization fail closed',()=>{assert.equal(liveAdmission().allowed,false);assert.throws(connectLive,/LIVE_CONNECTOR_DISABLED/);assert.throws(()=>mockConnector('unknown' as never,'erp'),/UNKNOWN_FIXTURE/);assert.throws(()=>mockConnector('clean','unknown' as never),/UNKNOWN_PROVIDER/)});
test('W12 grant required and exact tenant/provider/read-only/period scope',()=>{
 const c=mockConnector('exception','erp'),s=c.scope(),r={...s,dataset:'suppliers' as const,cursor:null};
 assert.throws(()=>c.read(r),/MOCK_SCOPE_DENIED/);c.authorize(s);assert.equal(c.read(r).rows.length,1);
 for(const patch of [{tenant:'TENANT-DEMO-B'},{provider:'accounting'},{period:'2026-10'},{mode:'write'},{fixture_only:false},{scope_id:'other'}])assert.throws(()=>c.read({...r,...patch} as never),/MOCK_SCOPE_DENIED/);
 assert.throws(()=>c.read({...r,dataset:'payments'}),/DATASET_NOT_ALLOWED/);
});
test('W12 grant expiry and irrevocable revocation checked before reads',()=>{
 let date=DATE;const c=mockConnector('clean','erp',()=>date),s=c.scope(),r={...s,dataset:'suppliers' as const,cursor:null};c.authorize(s);
 date=EXPIRY;assert.throws(()=>c.read(r),/MOCK_SCOPE_DENIED/);date=DATE;c.revoke();assert.throws(()=>c.read(r),/MOCK_SCOPE_DENIED/);assert.throws(()=>c.authorize(s),/MOCK_SCOPE_DENIED/);
});
test('W12 cursors cannot be transferred across dataset or tenant',()=>{
 const a=mockConnector('exception','logistics'),b=mockConnector('clean','logistics');a.authorize(a.scope());b.authorize(b.scope());
 const cursor=a.read({...a.scope(),dataset:'documents',cursor:null}).next;assert.ok(cursor);
 assert.throws(()=>b.read({...b.scope(),dataset:'documents',cursor}),/INVALID_CURSOR/);
 assert.throws(()=>a.read({...a.scope(),dataset:'shipments',cursor}),/INVALID_CURSOR/);
});
test('W12 bounded retries recover transient page errors',()=>{
 const b=collectFixtureBatch('exception',{fault:(r,n,p)=>{if(r.dataset==='documents'&&n===1)throw new RetryableRead('fixture');return p}});
 assert.equal(b.retries,5);assert.equal(b.reads,b.pages+5);assert.equal(b.files.length,16);
});
test('W12 retry exhaustion and terminal error abort collection',()=>{
 let tries=0;assert.throws(()=>collectFixtureBatch('clean',{fault:()=>{tries++;throw new RetryableRead('fixture')}}),/RETRY_EXHAUSTED/);assert.equal(tries,3);
 tries=0;assert.throws(()=>collectFixtureBatch('clean',{fault:()=>{tries++;throw Error('TERMINAL')}}),/TERMINAL/);assert.equal(tries,1);
});
test('W12 wrong page scope or dataset rejected',()=>{
 assert.throws(()=>collectFixtureBatch('clean',{fault:(_r,_n,p)=>({...p,scope:{...p.scope,tenant:'TENANT-DEMO-A'}})}),/INVALID_PAGE/);
 assert.throws(()=>collectFixtureBatch('clean',{fault:(_r,_n,p)=>({...p,dataset:'payments'})}),/INVALID_PAGE/);
});
test('W12 cursor replay, fabricated page and duplicate row rejected',()=>{
 assert.throws(()=>collectFixtureBatch('exception',{fault:(r,_n,p)=>r.dataset==='documents'&&r.cursor?{...p,next:r.cursor}:p}),/INVALID_NEXT_CURSOR/);
 assert.throws(()=>collectFixtureBatch('clean',{fault:(_r,_n,p)=>({...p,rows:[...p.rows,...p.rows,...p.rows]})}),/INVALID_PAGE/);
 assert.throws(()=>collectFixtureBatch('clean',{fault:(r,_n,p)=>r.dataset==='documents'?{...p,rows:[p.rows[0],p.rows[0]]}:p}),/DUPLICATE_SOURCE_KEY/);
});
test('W12 tampered, incomplete and invalid rows fail before ingestion',()=>{
 assert.throws(()=>collectFixtureBatch('clean',{fault:(r,_n,p)=>r.dataset==='suppliers'?{...p,rows:[{...p.rows[0],name:'Changed'}]}:p}),/SNAPSHOT_MISMATCH/);
 assert.throws(()=>collectFixtureBatch('clean',{fault:(r,_n,p)=>r.dataset==='documents'?{...p,next:null}:p}),/SNAPSHOT_MISMATCH/);
 assert.throws(()=>runConnectorRehearsal(['clean'],{fault:(r,_n,p)=>r.dataset==='suppliers'?{...p,rows:[{...p.rows[0],unexpected:'bad'}]}:p}),/INVALID_PAGE_ROW/);
});
test('W12 expiry rechecked on batch handoff',()=>{
 let date=DATE;const b=collectFixtureBatch('exception',{clock:()=>date});date=EXPIRY;assert.throws(b.assertAuthorized,/MOCK_SCOPE_DENIED/);
 let n=0;assert.throws(()=>collectFixtureBatch('clean',{clock:()=>n++>8?EXPIRY:DATE}),/MOCK_SCOPE_DENIED/);
});
test('W12 exact fixture bytes recovered through mock pagination, stable refresh',()=>{
 for(const name of ['exception','clean'] as const){
  const a=collectFixtureBatch(name),b=collectFixtureBatch(name);assert.equal(a.snapshot_sha,b.snapshot_sha);
  for(const f of a.files)assert.deepEqual(f.bytes,readFileSync(new URL('../fixtures/'+name+'/'+f.filename,import.meta.url)));
 }
});
test('W12 both tenants through true staging mapping and all reconciliation groups, refresh idempotent',()=>{
 const {results,live_admission}=runConnectorRehearsal();assert.equal(live_admission.allowed,false);assert.deepEqual(results.map(r=>r.candidates),[9,0]);assert.deepEqual(results.map(r=>r.landed_cost_minor),['2311000','1656000']);
 assert.deepEqual(results.map(r=>r.canonical_rows),[35,32]);assert.ok(results.every(r=>r.layers===10&&r.groups===4&&r.source_lineage_verified&&r.tenant_isolation_verified&&r.duplicate_uploads===16&&r.duplicate_promotion&&r.duplicate_runs));
});
