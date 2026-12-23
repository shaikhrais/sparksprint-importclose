import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdentityRehearsal,connectRealIdentity,realIdentityAdmission,IDENTITY_LIMITS as L,type Tenant} from '../src/identity.ts';
const A='TENANT-DEMO-A' as const,B='TENANT-DEMO-B' as const;
type R=ReturnType<typeof createIdentityRehearsal>;
type Subject=Parameters<R['mockProviderAuthenticate']>[1];
const startClock=Date.UTC(2026,11,23);
function setup(fn:(r:R,advance:(ms:number)=>void)=>void){let t=startClock;const r=createIdentityRehearsal(()=>t);try{fn(r,ms=>{t+=ms})}finally{r.close()}}
function login(r:R,tenant:Tenant,subject:Subject,code?:string){const {challenge}=r.start(tenant);return r.finish(challenge,r.mockProviderAuthenticate(challenge,subject,'mock_mfa'),code)}
const denied=(fn:()=>unknown)=>assert.throws(fn,/ACCESS_DENIED|FRESH_ADMIN_MFA_REQUIRED/);
test('W14 live identity explicitly blocked and production cannot start',()=>{
 assert.equal(realIdentityAdmission().allowed,false);assert.throws(connectRealIdentity,/REAL_IDENTITY_DISABLED/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(createIdentityRehearsal,/PRODUCTION_IDENTITY_DISABLED/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});
test('W14 server-issued one-time proof only; missing MFA, arbitrary claim and disabled account denied',()=>setup(r=>{
 let c=r.start(A);denied(()=>r.finish(c.challenge,'fake'));c=r.start(A);denied(()=>r.finish(c.challenge,r.mockProviderAuthenticate(c.challenge,'fixture-owner-a','single_factor')));
 c=r.start(A);denied(()=>r.mockProviderAuthenticate(c.challenge,'real-person' as never,'mock_mfa'));
 denied(()=>login(r,A,'fixture-disabled-a'));denied(()=>r.start('real-tenant' as never));denied(()=>r.finish('a','b',{sub:'ALICE',assurance:'mock_mfa'} as never));
}));
test('W14 proof cannot be minted twice or replayed across transactions',()=>setup(r=>{
 const c=r.start(A),p=r.mockProviderAuthenticate(c.challenge,'fixture-owner-a','mock_mfa');denied(()=>r.mockProviderAuthenticate(c.challenge,'fixture-owner-a','mock_mfa'));
 const other=r.start(A);denied(()=>r.finish(other.challenge,p));denied(()=>r.finish(c.challenge,p));
 const good=r.start(A),receipt=r.mockProviderAuthenticate(good.challenge,'fixture-owner-a','mock_mfa');assert.equal(r.finish(good.challenge,receipt).role,'customer_admin');denied(()=>r.finish(good.challenge,receipt));
}));
test('W14 proof and challenge expire before exchange',()=>setup((r,advance)=>{
 const c=r.start(A),p=r.mockProviderAuthenticate(c.challenge,'fixture-owner-a','mock_mfa');advance(L.proofMs);denied(()=>r.finish(c.challenge,p));
 const d=r.start(A);advance(L.challengeMs);denied(()=>r.mockProviderAuthenticate(d.challenge,'fixture-owner-a','mock_mfa'));
}));
test('W14 tenant selection does not create membership, session is tenant bound',()=>setup(r=>{
 denied(()=>login(r,B,'fixture-owner-a'));const a=login(r,A,'fixture-owner-a'),b=login(r,B,'fixture-owner-b');
 assert.equal(r.readRows(a.session,A,'suppliers').status,200);assert.equal(r.readRows(b.session,B,'suppliers').status,200);denied(()=>r.readRows(a.session,B,'suppliers'));denied(()=>r.listAccess(b.session,A));
 assert.notDeepEqual(r.readRows(a.session,A,'suppliers').body,r.readRows(b.session,B,'suppliers').body);
}));
test('W14 dataset role matrix enforced by actual reconciliation store',()=>setup(r=>{
 const finance=login(r,A,'fixture-finance-a'),warehouse=login(r,A,'fixture-warehouse-a'),customs=login(r,A,'fixture-customs-a'),supplier=login(r,A,'fixture-supplier-a');
 assert.equal(r.readRows(finance.session,A,'ledger').status,200);assert.equal(r.readRows(finance.session,A,'receipts').status,403);
 assert.equal(r.readRows(warehouse.session,A,'receipts').status,200);assert.equal(r.readRows(warehouse.session,A,'ledger').status,403);
 assert.equal(r.readRows(customs.session,A,'customs').status,200);assert.equal(r.readRows(customs.session,A,'ledger').status,403);
 assert.equal(r.readRows(supplier.session,A,'suppliers').status,403);denied(()=>r.listAccess(finance.session,A));
}));
test('W14 fresh owner only can issue restricted invites; prevent escalation and cross-tenant access',()=>setup(r=>{
 const owner=login(r,A,'fixture-owner-a'),a=login(r,A,'fixture-analyst-a');
 denied(()=>r.invite(a.session,A,'fixture-invitee-a','finance'));denied(()=>r.invite(owner.session,B,'fixture-invitee-a','finance'));denied(()=>r.invite(owner.session,A,'fixture-invitee-a','customer_admin' as never));denied(()=>r.invite(owner.session,A,'fixture-invitee-a','supplier' as never));
 const i=r.invite(owner.session,A,'fixture-invitee-a','finance');assert.equal(i.delivery,'not_sent_fixture_only');denied(()=>r.invite(owner.session,A,'fixture-invitee-a','warehouse'));assert.equal(r.listAccess(owner.session,A).invitations[0].state,'pending');
}));
test('W14 invite acceptance is subject and tenant bound, single use, no raw code in list or audit',()=>setup(r=>{
 const owner=login(r,A,'fixture-owner-a'),i=r.invite(owner.session,A,'fixture-invitee-a','finance');denied(()=>login(r,A,'fixture-invitee-b',i.code));denied(()=>login(r,B,'fixture-invitee-a',i.code));denied(()=>login(r,A,'fixture-invitee-a'));
 const s=login(r,A,'fixture-invitee-a',i.code);assert.equal(s.role,'finance');assert.equal(r.readRows(s.session,A,'ledger').status,200);denied(()=>login(r,A,'fixture-invitee-a',i.code));assert.equal(login(r,A,'fixture-invitee-a').role,'finance');
 const meta=r.listAccess(owner.session,A);assert.equal(meta.invitations[0].state,'accepted');assert.ok(!JSON.stringify(meta).includes(i.code));const audit=JSON.stringify(r.auditLog(owner.session,A));assert.ok(audit.includes('fixture_invite_accepted')&&!audit.includes(i.code)&&!audit.includes(s.session));
}));
test('W14 cancelled and expired invitations cannot grant access',()=>setup((r,advance)=>{
 const owner=login(r,A,'fixture-owner-a'),i=r.invite(owner.session,A,'fixture-invitee-a','analyst');assert.equal(r.cancelInvite(owner.session,A,i.id).cancelled,true);denied(()=>login(r,A,'fixture-invitee-a',i.code));
 const b=r.invite(owner.session,A,'fixture-invitee-b','warehouse');advance(L.inviteMs);denied(()=>login(r,A,'fixture-invitee-b',b.code));const fresh=login(r,A,'fixture-owner-a');assert.deepEqual(r.listAccess(fresh.session,A).invitations.map(x=>x.state),['cancelled','expired']);
}));
test('W14 invitation cancellation cannot cross tenant; pending invite can be cancelled only once',()=>setup(r=>{
 const a=login(r,A,'fixture-owner-a'),b=login(r,B,'fixture-owner-b'),i=r.invite(a.session,A,'fixture-invitee-a','warehouse');
 denied(()=>r.cancelInvite(b.session,B,i.id));r.cancelInvite(a.session,A,i.id);denied(()=>r.cancelInvite(a.session,A,i.id));
}));
test('W14 role change immediately revokes session and prevents privilege escalation',()=>setup(r=>{
 const a=login(r,A,'fixture-owner-a'),i=r.invite(a.session,A,'fixture-invitee-a','finance'),s=login(r,A,'fixture-invitee-a',i.code);
 denied(()=>r.changeAccess(a.session,A,'INVITEE_A','customer_admin' as never));denied(()=>r.changeAccess(a.session,A,'ALICE',null));r.changeAccess(a.session,A,'INVITEE_A','warehouse');denied(()=>r.readRows(s.session,A,'ledger'));
 const next=login(r,A,'fixture-invitee-a');assert.equal(next.role,'warehouse');assert.equal(r.readRows(next.session,A,'receipts').status,200);assert.equal(r.readRows(next.session,A,'ledger').status,403);r.changeAccess(a.session,A,'INVITEE_A',null);denied(()=>r.readRows(next.session,A,'receipts'));denied(()=>login(r,A,'fixture-invitee-a'));
}));
test('W14 one user with two tenant memberships keeps sessions and revocation independent',()=>setup(r=>{
 const a=login(r,A,'fixture-owner-a'),b=login(r,B,'fixture-owner-b'),ia=r.invite(a.session,A,'fixture-invitee-shared','finance'),ib=r.invite(b.session,B,'fixture-invitee-shared','warehouse'),sa=login(r,A,'fixture-invitee-shared',ia.code),sb=login(r,B,'fixture-invitee-shared',ib.code);
 r.changeAccess(a.session,A,'INVITEE_SHARED',null);denied(()=>r.readRows(sa.session,A,'ledger'));assert.equal(r.readRows(sb.session,B,'receipts').status,200);denied(()=>r.readRows(sb.session,A,'ledger'));
}));
test('W14 logout, idle/absolute expiration and freshness of admin MFA enforced',()=>setup((r,advance)=>{
 let a=login(r,A,'fixture-owner-a');r.logout(a.session,A);denied(()=>r.readRows(a.session,A,'ledger'));a=login(r,A,'fixture-owner-a');advance(L.adminFreshMs);
 assert.equal(r.readRows(a.session,A,'ledger').status,200);denied(()=>r.invite(a.session,A,'fixture-invitee-a','finance'));advance(L.idleMs);denied(()=>r.readRows(a.session,A,'ledger'));
 a=login(r,A,'fixture-owner-a');for(let i=0;i<4;i++){advance(L.idleMs-1000);assert.equal(r.readRows(a.session,A,'ledger').status,200)}advance(4000);denied(()=>r.readRows(a.session,A,'ledger'));
}));
test('W14 actual four reconciliation groups, authorized reports and tenant/run isolation',()=>setup(r=>{
 const a=login(r,A,'fixture-owner-a'),b=login(r,B,'fixture-owner-b'),analyst=login(r,A,'fixture-analyst-a'),fin=login(r,A,'fixture-finance-a');
 const runs=r.reconcile(a.session,A,'2026-12-23');assert.ok(runs.every(x=>x.status===201));assert.equal(runs[3].body.outputs.overall_candidate_count,9);assert.equal(r.reconcile(b.session,B,'2026-12-23')[3].body.outputs.overall_candidate_count,0);
 const run=runs[3].body.run_id;assert.equal(r.getRun(analyst.session,A,run).status,200);assert.equal(r.getRun(b.session,B,run).status,404);denied(()=>r.getRun(fin.session,A,run));denied(()=>r.reconcile(analyst.session,A,'2026-12-23'));
}));
test('W14 request limits bounded; teardown revokes ephemeral state',()=>setup((r,advance)=>{
 for(let i=0;i<60;i++)r.start(A);assert.throws(()=>r.start(A),/LOCAL_AUTH_LIMIT/);advance(L.challengeMs);assert.ok(r.start(A).challenge);
 const a=login(r,A,'fixture-owner-a');r.close();assert.throws(()=>r.readRows(a.session,A,'ledger'),/INVALID_REHEARSAL_CLOCK/);
}));
