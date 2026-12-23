// Synthetic reviewer queues only; no external recipients, free-text personal data or transport.
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {transaction} from './transaction.ts';
import type {Finding} from './rules/procurement.ts';
export const REVIEWERS={procurement:'Procurement reviewer',operations:'Operations reviewer',finance:'Finance reviewer',customs:'Customs reviewer',audit:'Audit reviewer'} as const;
type Reviewer=keyof typeof REVIEWERS;
type State='open'|'in_review'|'needs_evidence'|'reviewed'|'not_in_current_report';
type Kind='opened'|'relinked'|'evidence_changed'|'absent'|'reappeared'|'assigned'|'state_changed';
type Event={tenant_id:string,issue_id:string,version:number,publication_id:number,run_id:string,finding_sha:string,event_kind:Kind,state:State,reviewer_id:Reviewer,actor_id:string,created_ms:number,due_ms:number};
type Draft='assignment'|'evidence_changed'|'needs_evidence'|'overdue';
const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const closed=(e:Event)=>e.state==='reviewed'||e.state==='not_in_current_report';
const reviewer=(f:Finding):Reviewer=>f.layer==='customs'?'customs':f.layer==='finance'||f.layer==='cost'?'finance':f.layer==='audit'?'audit':['quality','warehouse','logistics'].includes(f.layer)?'operations':'procurement';
const due=(f:Finding,now:number)=>now+(f.severity==='high'?24:72)*3600000;
const latest=(db:DatabaseSync,t:string)=>db.prepare('SELECT e.* FROM exception_events e WHERE tenant_id=? AND version=(SELECT max(version) FROM exception_events x WHERE x.tenant_id=e.tenant_id AND x.issue_id=e.issue_id) ORDER BY issue_id').all(t) as unknown as Event[];
const latestPub=(db:DatabaseSync,t:string)=>db.prepare('SELECT * FROM portal_publications WHERE tenant_id=? ORDER BY id DESC LIMIT 1').get(t);
const candidates=(db:DatabaseSync,t:string,p:Record<string,unknown>)=>db.prepare('SELECT run_id,issue_id,finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id IN(?,?,?,?) ORDER BY issue_id').all(t,String(p.procurement_id),String(p.operations_id),String(p.customs_finance_id),String(p.cost_audit_id));
const assertAdmin=(db:DatabaseSync,t:string,a:string)=>{if(!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.role='customer_admin' AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1").get(t,a))throw new ExceptionError(403,'FORBIDDEN')};
export class ExceptionError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
function append(db:DatabaseSync,e:Event,draft?:Draft){
 db.prepare('INSERT INTO exception_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(...[e.tenant_id,e.issue_id,e.version,e.publication_id,e.run_id,e.finding_sha,e.event_kind,e.state,e.reviewer_id,e.actor_id,e.created_ms,e.due_ms]);
 if(draft)notify(db,e,draft,e.created_ms);
}
function notify(db:DatabaseSync,e:Event,kind:Draft,now:number){
 return Number(db.prepare('INSERT INTO exception_notifications(tenant_id,issue_id,event_version,kind,created_ms) VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,issue_id,event_version,kind) DO NOTHING').run(e.tenant_id,e.issue_id,e.version,kind,now).changes);
}
export function syncExceptionPublication(db:DatabaseSync,t:string,a:string,now=Date.now()){
 return transaction(db,()=>{
  const p=latestPub(db,t);if(!p)return;
  const id=Number(p.id);
  if(db.prepare('SELECT 1 FROM exception_publications WHERE tenant_id=? AND publication_id=?').get(t,id))return;
  assertAdmin(db,t,a);
  db.prepare('INSERT INTO exception_publications VALUES(?,?)').run(t,id);
  const old=new Map(latest(db,t).map(e=>[e.issue_id,e])),seen=new Set<string>();
  for(const r of candidates(db,t,p)){
   const issue=String(r.issue_id),prior=old.get(issue),sha=hash(String(r.finding_json)),f=JSON.parse(String(r.finding_json)) as Finding;
   if(seen.has(issue))throw Error('Duplicate publication issue');seen.add(issue);
   const kind:Kind=!prior?'opened':prior.state==='not_in_current_report'?'reappeared':prior.finding_sha!==sha?'evidence_changed':'relinked';
   const reset=kind!=='relinked';
   append(db,{tenant_id:t,issue_id:issue,version:(prior?.version??0)+1,publication_id:id,run_id:String(r.run_id),finding_sha:sha,event_kind:kind,state:reset?'open':prior!.state,reviewer_id:prior?.reviewer_id??reviewer(f),actor_id:a,created_ms:now,due_ms:reset?due(f,now):prior!.due_ms},kind==='opened'?'assignment':reset?'evidence_changed':undefined);
  }
  for(const e of old.values())if(!seen.has(e.issue_id))append(db,{...e,version:e.version+1,publication_id:id,event_kind:'absent',state:'not_in_current_report',actor_id:a,created_ms:now});
 });
}
const finding=(db:DatabaseSync,e:Event)=>JSON.parse(String(db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? AND issue_id=?').get(e.tenant_id,e.run_id,e.issue_id)!.finding_json)) as Finding;
export function exceptionQueue(db:DatabaseSync,t:string,admin:boolean,now=Date.now()){
 const tasks=latest(db,t).map(e=>{const f=finding(db,e),base={issue_id:e.issue_id,title:f.title,layer:f.layer,severity:f.severity,state:e.state};
  return admin?{...base,version:e.version,reviewer_id:e.reviewer_id,due_ms:e.due_ms,overdue:!closed(e)&&e.due_ms<=now,publication_id:e.publication_id,run_id:e.run_id}:base});
 return {fixture_only:true,tasks,...(admin?{reviewers:REVIEWERS,notifications:db.prepare('SELECT n.id,n.issue_id,n.event_version,n.kind,n.created_ms,e.reviewer_id,CASE WHEN a.notification_id IS NULL THEN 0 ELSE 1 END AS acknowledged FROM exception_notifications n JOIN exception_events e ON e.tenant_id=n.tenant_id AND e.issue_id=n.issue_id AND e.version=n.event_version LEFT JOIN exception_notification_acks a ON a.notification_id=n.id WHERE n.tenant_id=? ORDER BY n.id DESC LIMIT 100').all(t).map(n=>({...n,delivery_state:'local_draft',historical:!tasks.some(t=>t.issue_id===n.issue_id&&'version' in t&&t.version===n.event_version)}))}:{})};
}
function current(db:DatabaseSync,t:string,issue:unknown,version:unknown){
 if(typeof issue!=='string'||!/^[a-f0-9]{32}$/.test(issue)||typeof version!=='number'||!Number.isSafeInteger(version)||version<1)throw new ExceptionError(400,'INVALID_EXCEPTION_VERSION');
 const e=latest(db,t).find(e=>e.issue_id===issue);if(!e)throw new ExceptionError(404,'NOT_FOUND');
 if(e.version!==version||e.publication_id!==latestPub(db,t)?.id)throw new ExceptionError(409,'STALE_EXCEPTION_VERSION');
 if(e.state==='not_in_current_report')throw new ExceptionError(409,'NOT_IN_CURRENT_REPORT');
 return e;
}
const transitions:Record<State,State[]>={open:['in_review'],in_review:['needs_evidence','reviewed'],needs_evidence:['in_review'],reviewed:['in_review'],not_in_current_report:[]};
export function changeException(db:DatabaseSync,t:string,a:string,issue:unknown,version:unknown,kind:'assigned'|'state_changed',value:unknown,now=Date.now()){
 assertAdmin(db,t,a);
 return transaction(db,()=>{
  const e=current(db,t,issue,version);
  if(typeof value!=='string'||(kind==='assigned'?!Object.hasOwn(REVIEWERS,value):!Object.hasOwn(transitions,value)||value==='not_in_current_report'))throw new ExceptionError(400,'INVALID_EXCEPTION_CHANGE');
  if(kind==='assigned'?e.reviewer_id===value:e.state===value)return {duplicate:true,version:e.version};
  if(kind==='state_changed'&&!transitions[e.state].includes(value as State))throw new ExceptionError(409,'INVALID_EXCEPTION_TRANSITION');
  const next={...e,version:e.version+1,event_kind:kind,actor_id:a,created_ms:now,...(kind==='assigned'?{reviewer_id:value as Reviewer}:{state:value as State,...(e.state==='reviewed'?{due_ms:due(finding(db,e),now)}:{})})};
  append(db,next,kind==='assigned'?'assignment':value==='needs_evidence'?'needs_evidence':undefined);
  return {version:next.version,state:next.state};
 });
}
export function exceptionHistory(db:DatabaseSync,t:string,a:string,issue:unknown){
 assertAdmin(db,t,a);if(typeof issue!=='string'||!/^[a-f0-9]{32}$/.test(issue))throw new ExceptionError(400,'INVALID_ISSUE_ID');
 const events=db.prepare('SELECT version,publication_id,run_id,event_kind,state,reviewer_id,actor_id,created_ms,due_ms,finding_sha FROM exception_events WHERE tenant_id=? AND issue_id=? ORDER BY version DESC LIMIT 200').all(t,issue);
 if(!events.length)throw new ExceptionError(404,'NOT_FOUND');return {events};
}
export function draftReminders(db:DatabaseSync,t:string,a:string,now=Date.now()){
 assertAdmin(db,t,a);
 return transaction(db,()=>({created:latest(db,t).filter(e=>!closed(e)&&e.due_ms<=now&&!db.prepare("SELECT 1 FROM exception_notifications n JOIN exception_events x ON x.tenant_id=n.tenant_id AND x.issue_id=n.issue_id AND x.version=n.event_version WHERE n.tenant_id=? AND n.issue_id=? AND n.kind='overdue' AND x.due_ms=? AND x.reviewer_id=?").get(t,e.issue_id,e.due_ms,e.reviewer_id)).reduce((n,e)=>n+notify(db,e,'overdue',now),0),delivery_state:'local_draft'}));
}
export function acknowledgeDraft(db:DatabaseSync,t:string,a:string,id:unknown,now=Date.now()){
 assertAdmin(db,t,a);
 if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1)throw new ExceptionError(400,'INVALID_NOTIFICATION');
 return transaction(db,()=>{
  if(!db.prepare('SELECT 1 FROM exception_notifications WHERE id=? AND tenant_id=?').get(id,t))throw new ExceptionError(404,'NOT_FOUND');
  const r=db.prepare('INSERT INTO exception_notification_acks VALUES(?,?,?,?) ON CONFLICT(notification_id) DO NOTHING').run(id,t,a,now);
  return {acknowledged:true,duplicate:r.changes===0,delivery_state:'local_draft'};
 });
}
// Verify journal evidence references and active tasks against the latest synchronized publication.
// Migration v9 may contain historical publications without W20 events; bootstrap syncs latest only.
export function validateExceptionStorage(db:DatabaseSync,strict=true){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<10)return;
 for(const e of db.prepare('SELECT * FROM exception_events ORDER BY tenant_id,issue_id,version').all() as unknown as Event[]){
  const row=db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? AND issue_id=?').get(e.tenant_id,e.run_id,e.issue_id);
  if(!row||e.finding_sha!==hash(String(row.finding_json)))throw Error('Invalid exception evidence digest');
  const prev=e.version>1?db.prepare('SELECT 1 FROM exception_events WHERE tenant_id=? AND issue_id=? AND version=?').get(e.tenant_id,e.issue_id,e.version-1):true;
  if(!prev)throw Error('Invalid exception event chain');
 }
 for(const {id} of db.prepare('SELECT id FROM tenants').all()){
  const t=String(id),p=latestPub(db,t);if(!p)continue;
  const marker=db.prepare('SELECT 1 FROM exception_publications WHERE tenant_id=? AND publication_id=?').get(t,Number(p.id));
  if(!marker){if(strict)throw Error('Latest publication missing exception sync');continue}
  const events=latest(db,t),active=events.filter(e=>e.state!=='not_in_current_report').map(e=>e.issue_id).sort();
  if(events.some(e=>e.publication_id!==p.id)||JSON.stringify(active)!==JSON.stringify(candidates(db,t,p).map(r=>r.issue_id).sort())||candidates(db,t,p).some(r=>!events.some(e=>e.issue_id===r.issue_id&&e.run_id===r.run_id&&e.state!=='not_in_current_report')))throw Error('Exception queue publication mismatch');
 }
}
