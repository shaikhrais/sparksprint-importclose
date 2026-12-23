// W14 isolated identity-policy rehearsal. No real identity provider, passwords, MFA factors,
// HTTP endpoint, emails, secrets, or persistent customer accounts. Do not expose this mock.
import {createHash,randomBytes} from 'node:crypto';
import {openLocal,loadFixtures,createLocalService} from './store.ts';
import type {Dataset} from './contract.ts';

export const IDENTITY_LIMITS=Object.freeze({challengeMs:120000,proofMs:60000,inviteMs:24*3600000,sessionMs:3600000,idleMs:15*60000,adminFreshMs:5*60000,maxPending:64,maxSessions:32,maxInvites:64});
const TENANTS=['TENANT-DEMO-A','TENANT-DEMO-B'] as const;
export type Tenant=typeof TENANTS[number];
const SUBJECTS={
 'fixture-owner-a':'ALICE','fixture-owner-b':'BOB','fixture-analyst-a':'ANALYST',
 'fixture-finance-a':'FINANCE','fixture-warehouse-a':'WAREHOUSE','fixture-customs-a':'CUSTOMS',
 'fixture-supplier-a':'SUPPLIER','fixture-disabled-a':'DISABLED',
 'fixture-invitee-a':'INVITEE_A','fixture-invitee-b':'INVITEE_B','fixture-invitee-shared':'INVITEE_SHARED'
} as const;
type Subject=keyof typeof SUBJECTS;
type Role='customer_admin'|'analyst'|'warehouse'|'finance'|'customs_reviewer'|'supplier';
const INVITABLE=['analyst','warehouse','finance','customs_reviewer'] as const;
type InviteRole=typeof INVITABLE[number];
const roles:readonly string[]=INVITABLE;
const issuer='fixture://importclose-identity',audience='importclose-local-rehearsal';
const opaque=()=>randomBytes(32).toString('hex');
const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const usable=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tenantOk=(x:unknown):x is Tenant=>(TENANTS as readonly unknown[]).includes(x);
const subjectOk=(x:unknown):x is Subject=>typeof x==='string'&&Object.hasOwn(SUBJECTS,x);
const deny=(code='ACCESS_DENIED'):never=>{throw Error(code)};
type Challenge={tenant:Tenant,nonce:string,expires:number,proofIssued:boolean};
type Proof={issuer:string,audience:string,sub:Subject,nonce:string,challenge:string,assurance:'single_factor'|'mock_mfa',authTime:number,expires:number};
type Session={user:string,tenant:Tenant,role:Role,serviceToken:string,authTime:number,expires:number,lastSeen:number};
type Invite={id:string,digest:string,tenant:Tenant,subject:Subject,user:string,role:InviteRole,inviter:string,expires:number,state:'pending'|'accepted'|'cancelled'|'expired'};

export function realIdentityAdmission(){return {allowed:false,mode:'fixture_only',reasons:['approved real identity provider and phishing-resistant authentication required','hosted callback, session, recovery and role lifecycle unqualified','customer authority and independent security review absent']}}
export function connectRealIdentity():never{return deny('REAL_IDENTITY_DISABLED')}

export function createIdentityRehearsal(clock:()=>number=Date.now){
 if(process.env.NODE_ENV==='production')deny('PRODUCTION_IDENTITY_DISABLED');
 const db=openLocal();loadFixtures(db);
 for(const id of ['INVITEE_A','INVITEE_B','INVITEE_SHARED'])db.prepare('INSERT INTO users(id,enabled) VALUES(?,1)').run(id);
 const data=createLocalService(db),challenges=new Map<string,Challenge>(),proofs=new Map<string,Proof>(),sessions=new Map<string,Session>(),invites=new Map<string,Invite>();
 let closed=false,last=Number.MIN_SAFE_INTEGER;
 const attempts:number[]=[];
 const now=()=>{const t=clock();if(closed||!Number.isSafeInteger(t)||t<0||t<last)deny('INVALID_REHEARSAL_CLOCK');last=t;return t};
 const member=(tenant:Tenant,user:string)=>db.prepare('SELECT m.role,m.enabled,u.enabled AS user_enabled FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND t.fixture_only=1').get(tenant,user);
 const activeRole=(tenant:Tenant,user:string):Role|undefined=>{const m=member(tenant,user);return m?.enabled===1&&m.user_enabled===1?m.role as Role:undefined};
 const audit=(tenant:Tenant,user:string,operation:string,target:string)=>db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,user,operation,target);
 const tx=<T>(fn:()=>T):T=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 function drop(id:string){const s=sessions.get(id);if(s){data.revoke(s.serviceToken);sessions.delete(id)}}
 function cleanup(t:number){
  for(const [k,c] of challenges)if(c.expires<=t)challenges.delete(k);
  for(const [k,p] of proofs)if(p.expires<=t||!challenges.has(p.challenge))proofs.delete(k);
  for(const [k,s] of sessions)if(s.expires<=t||s.lastSeen+IDENTITY_LIMITS.idleMs<=t)drop(k);
  for(const i of invites.values())if(i.state==='pending'&&i.expires<=t)i.state='expired';
 }
 function start(tenant:Tenant){
  const t=now();cleanup(t);if(!tenantOk(tenant))deny();
  while(attempts.length&&attempts[0]+60000<=t)attempts.shift();
  if(attempts.length>=60||challenges.size>=IDENTITY_LIMITS.maxPending)deny('LOCAL_AUTH_LIMIT');
  attempts.push(t);const challenge=opaque(),nonce=opaque();challenges.set(challenge,{tenant,nonce,expires:t+IDENTITY_LIMITS.challengeMs,proofIssued:false});return {challenge,nonce,mode:'fixture_only'};
 }
 // Trusted QA driver, NOT an authenticator. The fixture runner selects an imaginary subject
 // and assurance level. The relying-party interface accepts only the opaque receipt, never claims.
 function mockProviderAuthenticate(challenge:string,subject:Subject,assurance:'single_factor'|'mock_mfa'){
  const t=now();cleanup(t);const c=usable(challenge)?challenges.get(challenge):undefined;
  if(!c||c.proofIssued||!subjectOk(subject)||!['single_factor','mock_mfa'].includes(assurance))deny();
  c.proofIssued=true;const receipt=opaque();
  proofs.set(receipt,{issuer,audience,sub:subject,nonce:c.nonce,challenge,assurance,authTime:t,expires:Math.min(c.expires,t+IDENTITY_LIMITS.proofMs)});
  return receipt;
 }
 function finish(challenge:string,receipt:string,inviteCode?:string){
  const t=now();cleanup(t);const c=usable(challenge)?challenges.get(challenge):undefined,p=usable(receipt)?proofs.get(receipt):undefined;
  if(c)challenges.delete(challenge);if(p)proofs.delete(receipt); // One attempt; no replay, including wrong transaction.
  if(!c||!p||p.challenge!==challenge||p.nonce!==c.nonce||p.issuer!==issuer||p.audience!==audience||p.assurance!=='mock_mfa'||p.authTime>t||p.expires<=t||!subjectOk(p.sub))deny();
  const user=SUBJECTS[p.sub],tenant=c.tenant;
  let role=activeRole(tenant,user),accepted:Invite|undefined;
  if(inviteCode!==undefined){
   if(!usable(inviteCode))deny();const hash=sha(inviteCode);
   const i=[...invites.values()].find(i=>i.digest===hash);
   if(!i||i.state!=='pending'||i.expires<=t||i.tenant!==tenant||i.subject!==p.sub||i.user!==user||activeRole(tenant,i.inviter)!=='customer_admin'||member(tenant,user)||db.prepare('SELECT enabled FROM users WHERE id=?').get(user)?.enabled!==1)deny();
   accepted=i;role=i.role;
  }
  if(!role||sessions.size>=IDENTITY_LIMITS.maxSessions)deny();
  const token=data.issueFixtureSession(user,IDENTITY_LIMITS.sessionMs),session=opaque();
  try{
   tx(()=>{
    if(accepted){db.prepare('INSERT INTO memberships(tenant_id,user_id,role,enabled) VALUES(?,?,?,1)').run(tenant,user,role);audit(tenant,accepted.inviter,'fixture_invite_accepted',accepted.id)}
    audit(tenant,user,'fixture_identity_login',user);
   });
   if(accepted)accepted.state='accepted';
   sessions.set(session,{user,tenant,role,serviceToken:token,authTime:p.authTime,expires:t+IDENTITY_LIMITS.sessionMs,lastSeen:t});
   return {session,tenant,role,assurance:'mock_mfa',fixture_only:true};
  }catch(e){data.revoke(token);throw e}
 }
 function requireSession(session:string,tenant:Tenant,admin=false){
  const t=now();cleanup(t);const s=usable(session)?sessions.get(session):undefined;
  if(!s||!tenantOk(tenant)||s.tenant!==tenant)deny();
  if(activeRole(s.tenant,s.user)!==s.role){drop(session);deny()}
  if(admin&&(s.role!=='customer_admin'||t-s.authTime>=IDENTITY_LIMITS.adminFreshMs))deny('FRESH_ADMIN_MFA_REQUIRED');
  s.lastSeen=t;return s;
 }
 function invite(session:string,tenant:Tenant,subject:Subject,role:InviteRole){
  const s=requireSession(session,tenant,true),t=now();if(!subjectOk(subject)||!roles.includes(role)||!SUBJECTS[subject].startsWith('INVITEE_'))deny();
  const user=SUBJECTS[subject];if(member(tenant,user)||invites.size>=IDENTITY_LIMITS.maxInvites||[...invites.values()].some(i=>i.tenant===tenant&&i.user===user&&i.state==='pending'))deny();
  const code=opaque(),id=opaque();const i:Invite={id,digest:sha(code),tenant,subject,user,role,inviter:s.user,expires:t+IDENTITY_LIMITS.inviteMs,state:'pending'};
  audit(tenant,s.user,'fixture_invite_created',id);invites.set(id,i);return {id,code,expires:i.expires,delivery:'not_sent_fixture_only'};
 }
 function cancelInvite(session:string,tenant:Tenant,id:string){
  const s=requireSession(session,tenant,true),i=invites.get(id);if(!i||i.tenant!==tenant||i.state!=='pending')deny();
  audit(tenant,s.user,'fixture_invite_cancelled',i.id);i.state='cancelled';return {cancelled:true};
 }
 function listAccess(session:string,tenant:Tenant){
  requireSession(session,tenant,true);
  return {members:db.prepare('SELECT user_id,role,enabled FROM memberships WHERE tenant_id=? ORDER BY user_id').all(tenant),
   invitations:[...invites.values()].filter(i=>i.tenant===tenant).map(({id,user,role,state,expires})=>({id,user,role,state,expires})),
   fixture_only:true};
 }
 function changeAccess(session:string,tenant:Tenant,user:string,role:InviteRole|null){
  const s=requireSession(session,tenant,true),target=activeRole(tenant,user);
  if(!target||!roles.includes(target)||user===s.user||(role!==null&&!roles.includes(role)))deny();
  tx(()=>{if(role===null)db.prepare('UPDATE memberships SET enabled=0 WHERE tenant_id=? AND user_id=?').run(tenant,user);else db.prepare('UPDATE memberships SET role=? WHERE tenant_id=? AND user_id=?').run(role,tenant,user);audit(tenant,s.user,role===null?'fixture_access_revoked':'fixture_role_changed',user)});
  for(const [id,ss] of sessions)if(ss.tenant===tenant&&ss.user===user)drop(id);
  return {updated:true,fixture_only:true};
 }
 function readRows(session:string,tenant:Tenant,dataset:Dataset){const s=requireSession(session,tenant);return data.readRows(s.serviceToken,s.tenant,dataset)}
 function reconcile(session:string,tenant:Tenant,asOf:string){const s=requireSession(session,tenant,true);return [data.runProcurement,data.runOperations,data.runCustomsFinance,data.runCostAudit].map(fn=>fn(s.serviceToken,s.tenant,asOf))}
 function getRun(session:string,tenant:Tenant,id:string){const s=requireSession(session,tenant);if(!['customer_admin','analyst'].includes(s.role))deny();return data.getReconciliationRun(s.serviceToken,s.tenant,id)}
 function auditLog(session:string,tenant:Tenant){requireSession(session,tenant,true);return db.prepare('SELECT actor_id,operation,target_id,outcome FROM audit_events WHERE tenant_id=? ORDER BY id').all(tenant)}
 function close(){if(closed)return;for(const id of sessions.keys())drop(id);challenges.clear();proofs.clear();invites.clear();db.close();closed=true}
 function logout(session:string,tenant:Tenant){requireSession(session,tenant);drop(session);return {logged_out:true}}
 return {start,mockProviderAuthenticate,finish,invite,cancelInvite,listAccess,changeAccess,readRows,reconcile,getRun,auditLog,logout,close};
}
