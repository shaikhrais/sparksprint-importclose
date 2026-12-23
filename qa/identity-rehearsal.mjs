import assert from 'node:assert/strict';
import {createIdentityRehearsal,realIdentityAdmission} from '../src/identity.ts';
const r=createIdentityRehearsal();const A='TENANT-DEMO-A',B='TENANT-DEMO-B';
const login=(tenant,subject,invite)=>{const {challenge}=r.start(tenant);return r.finish(challenge,r.mockProviderAuthenticate(challenge,subject,'mock_mfa'),invite)};
try{
 const a=login(A,'fixture-owner-a'),b=login(B,'fixture-owner-b');
 const invitation=r.invite(a.session,A,'fixture-invitee-shared','finance'),i=login(A,'fixture-invitee-shared',invitation.code);
 assert.equal(r.readRows(i.session,A,'ledger').status,200);assert.equal(r.readRows(i.session,A,'receipts').status,403);assert.throws(()=>r.readRows(i.session,B,'ledger'),/ACCESS_DENIED/);
 const results=[r.reconcile(a.session,A,'2026-12-23'),r.reconcile(b.session,B,'2026-12-23')];assert.ok(results.flat().every(x=>x.status===201));const candidates=results.map(x=>x[3].body.outputs.overall_candidate_count);assert.deepEqual(candidates,[9,0]);
 const run=results[0][3].body.run_id;assert.equal(r.getRun(b.session,B,run).status,404);
 r.changeAccess(a.session,A,'INVITEE_SHARED','warehouse');assert.throws(()=>r.readRows(i.session,A,'ledger'),/ACCESS_DENIED/);
 const next=login(A,'fixture-invitee-shared');assert.equal(r.readRows(next.session,A,'receipts').status,200);assert.equal(r.readRows(next.session,A,'ledger').status,403);
 r.changeAccess(a.session,A,'INVITEE_SHARED',null);assert.throws(()=>r.readRows(next.session,A,'receipts'),/ACCESS_DENIED/);assert.throws(()=>login(A,'fixture-invitee-shared'),/ACCESS_DENIED/);
 const ops=r.auditLog(a.session,A).map(x=>x.operation);assert.ok(['fixture_invite_created','fixture_invite_accepted','fixture_role_changed','fixture_access_revoked'].every(op=>ops.includes(op)));
 r.logout(a.session,A);assert.throws(()=>r.readRows(a.session,A,'ledger'),/ACCESS_DENIED/);
 console.log(JSON.stringify({mode:'FIXTURE_IDENTITY_REHEARSAL_ONLY',tenant_count:2,assurance:'SIMULATED_MFA_NOT_REAL_AUTHENTICATION',invitation:'accepted_no_delivery',tenant_isolation:true,role_permissions:true,role_change_revoked_old_session:true,membership_revocation:true,logout:true,access_audit:true,reconciliation_candidates:candidates,live_admission:realIdentityAdmission()},null,2));
}finally{r.close()}
