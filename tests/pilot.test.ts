import test from 'node:test';
import assert from 'node:assert/strict';
import {createPilotRehearsal,realPilotAdmission,PILOT_DATE} from '../src/pilot.ts';
import {runPilotRehearsal} from '../src/pilot-rehearsal.ts';
const D=PILOT_DATE,E='2026-12-24';
function authorized(){
 const p=createPilotRehearsal('exception'),s=p.snapshot().scope;p.reviewScope('fixture_admin',s,D);p.authorize('mock_importer',s,D,E);return {p,s};
}
function reconciled(expectedCost=true,count=9){
 const {p,s}=authorized();p.stage('fixture_admin',s,D,{staged:16,manifest_verified:true});p.promote('fixture_admin',s,D,{promoted:16,source_lineage_verified:true});p.reconcile('fixture_admin',s,D,{groups:4,layers:10,candidates:count,expected_candidates:9,expected_cost_matched:expectedCost});return {p,s};
}
test('real customer pilot remains denied independent of synthetic lifecycle',()=>{
 assert.equal(realPilotAdmission().allowed,false);assert.throws(()=>createPilotRehearsal('actual-customer' as never),/Unknown bundled fixture/);
 const {p}=authorized();assert.equal(p.snapshot().real_customer_admitted,false);assert.equal(realPilotAdmission().allowed,false);
});
test('mock importer authorization requires prior exact scope and designated role',()=>{
 const p=createPilotRehearsal('exception'),s=p.snapshot().scope;
 assert.throws(()=>p.authorize('mock_importer',s,D,E),/phase or actor/);assert.throws(()=>p.reviewScope('mock_importer',s,D),/phase or actor/);
 p.reviewScope('fixture_admin',s,D);assert.throws(()=>p.authorize('fixture_admin',s,D,E),/phase or actor/);assert.equal(p.snapshot().phase,'scope_reviewed');
 p.authorize('mock_importer',s,D,E);assert.equal(p.snapshot().phase,'mock_authorized');assert.throws(()=>p.authorize('mock_importer',s,D,E));
});
test('wrong tenant, fixture, datasets, dates, access mode and extra scope fields fail closed',()=>{
 const p=createPilotRehearsal('exception'),s=p.snapshot().scope;
 for(const changed of [{...s,tenant:'TENANT-DEMO-B'},{...s,fixture:'clean'},{...s,datasets:s.datasets.slice(1)},{...s,period_end:'2026-12-31'},{...s,mode:'live'},{...s,extra:'external source'}])assert.throws(()=>p.reviewScope('fixture_admin',changed as typeof s,D),/scope mismatch/);
 assert.equal(p.snapshot().phase,'planned');p.reviewScope('fixture_admin',s,D);
 assert.throws(()=>p.authorize('mock_importer',{...s,tenant:'TENANT-DEMO-B'},D,E),/scope mismatch/);
});
test('date validity, expiration and backwards events block processing before source ingestion',()=>{
 const p=createPilotRehearsal('exception'),s=p.snapshot().scope;p.reviewScope('fixture_admin',s,D);
 assert.throws(()=>p.authorize('mock_importer',s,'2026-02-30',E));assert.throws(()=>p.authorize('mock_importer',s,D,'2026-12-22'),/expiry/);
 p.authorize('mock_importer',s,D,E);
 assert.throws(()=>p.checkBeforeOperation('fixture_admin',s,'mock_authorized','2026-12-25'),/expired/);
 assert.throws(()=>p.checkBeforeOperation('fixture_admin',s,'mock_authorized','2026-12-22'),/date/);
 assert.equal(p.snapshot().counts.staged,0);
});
test('revocation prohibits any further processing and cannot be reversed silently',()=>{
 const {p,s}=authorized();assert.throws(()=>p.revoke('fixture_admin',D),/importer/);p.revoke('mock_importer',D);
 assert.equal(p.snapshot().phase,'revoked');assert.throws(()=>p.stage('fixture_admin',s,D,{staged:16,manifest_verified:true}),/closed or revoked/);assert.throws(()=>p.authorize('mock_importer',s,D,E));
});
test('stage manifest, promotion lineage, ordered processing and exact scope are mandatory',()=>{
 const {p,s}=authorized();assert.throws(()=>p.promote('fixture_admin',s,D,{promoted:16,source_lineage_verified:true}),/phase/);
 assert.throws(()=>p.stage('fixture_admin',s,D,{staged:15,manifest_verified:true}));assert.throws(()=>p.stage('fixture_admin',s,D,{staged:16,manifest_verified:false}));
 p.checkBeforeOperation('fixture_admin',s,'mock_authorized',D);p.stage('fixture_admin',s,D,{staged:16,manifest_verified:true});
 assert.throws(()=>p.promote('fixture_admin',s,D,{promoted:16,source_lineage_verified:false}));assert.throws(()=>p.promote('fixture_admin',{...s,tenant:'TENANT-DEMO-B'},D,{promoted:16,source_lineage_verified:true}));assert.equal(p.snapshot().phase,'staged');
 p.promote('fixture_admin',s,D,{promoted:16,source_lineage_verified:true});
 assert.throws(()=>p.reconcile('fixture_admin',s,D,{groups:3,layers:10,candidates:9,expected_candidates:9,expected_cost_matched:true}));
 assert.throws(()=>p.reconcile('fixture_admin',s,D,{groups:4,layers:9,candidates:9,expected_candidates:9,expected_cost_matched:true}));
});
test('candidate review completeness, separate mock acceptance role, incorrect oracle or cost block acceptance',()=>{
 const {p,s}=reconciled(false);assert.throws(()=>p.review('fixture_reviewer',s,D,{reviewed:8,tenant_isolation_verified:true}));assert.throws(()=>p.review('fixture_reviewer',s,D,{reviewed:9,tenant_isolation_verified:false}));
 p.review('fixture_reviewer',s,D,{reviewed:9,tenant_isolation_verified:true});assert.throws(()=>p.accept('fixture_admin',s,D));assert.throws(()=>p.accept('mock_importer',s,D),/acceptance failed/);
 const q=reconciled(true,8);q.p.review('fixture_reviewer',q.s,D,{reviewed:8,tenant_isolation_verified:true});assert.throws(()=>q.p.accept('mock_importer',q.s,D),/acceptance failed/);
});
test('successful fixture acceptance and close, immutable external snapshot, no further action',()=>{
 const {p,s}=reconciled();p.review('fixture_reviewer',s,D,{reviewed:9,tenant_isolation_verified:true});p.accept('mock_importer',s,D);p.close('fixture_admin','2026-12-25');
 const report=p.snapshot();assert.equal(report.phase,'closed');assert.equal(report.counts.reviewed,9);assert.equal(report.real_customer_admitted,false);
 report.events.length=0;report.scope.datasets.length=0;assert.equal(p.snapshot().events.length,8);assert.equal(p.snapshot().scope.datasets.length,16);
 assert.throws(()=>p.revoke('mock_importer','2026-12-25'),/closed or revoked/);
});
test('end-to-end exception pilot uses actual staged files, mapping, four reports, evidence and review workflow',async()=>{
 const r=await runPilotRehearsal('exception');assert.equal(r.phase,'closed');assert.equal(r.counts.staged,16);assert.equal(r.counts.promoted,16);assert.equal(r.counts.groups,4);assert.equal(r.counts.layers,10);assert.equal(r.counts.candidates,9);assert.equal(r.counts.reviewed,9);assert.equal(r.estimated_cost_minor,'2311000');assert.equal(r.cost_state,'provisional');assert.equal(r.counts.tenant_isolation_verified,true);assert.equal(r.real_admission.allowed,false);
});
test('end-to-end clean pilot preserves zero candidate count without false savings or actual approval',async()=>{
 const r=await runPilotRehearsal('clean');assert.equal(r.phase,'closed');assert.equal(r.counts.staged,16);assert.equal(r.counts.candidates,0);assert.equal(r.counts.reviewed,0);assert.equal(r.estimated_cost_minor,'1656000');assert.equal(r.cost_state,'reviewed_inputs');assert.equal(r.real_customer_admitted,false);
});
