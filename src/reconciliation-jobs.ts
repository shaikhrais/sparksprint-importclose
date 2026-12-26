// W22 fixture-only scheduler; no external sources, transmissions or automatic customer release.
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {transaction} from './transaction.ts';
import {SCHEMAS,validCell} from './contract.ts';
const ADMINS={'TENANT-DEMO-A':'PORTAL_ADMIN_A','TENANT-DEMO-B':'PORTAL_ADMIN_B'} as const;
type Tenant=keyof typeof ADMINS;
type Mode='dry_run'|'publish_sample';
type State='queued'|'running'|'retry_wait'|'succeeded'|'failed'|'cancelled';
type Code='PROCESSING_ERROR'|'LEASE_EXPIRED'|'STALE_SOURCE_SNAPSHOT'|'STALE_REPORT_DATE'|'SOURCE_NOT_READY'|'AUTHORIZATION_REVOKED';
type Schedule={tenant_id:string,version:number,enabled:number,mode:Mode,interval_minutes:number,first_due_ms:number,created_by:string,created_ms:number};
type Job={id:number,tenant_id:string,request_key:string,mode:Mode,as_of:string,due_ms:number,source_refs_json:string,source_sha:string,schedule_version:number|null,skipped_slots:number,created_by:string,created_ms:number};
type Event={tenant_id:string,job_id:number,version:number,state:State,attempt:number,created_ms:number,available_ms:number|null,lease_until_ms:number|null,error_code:Code|null,candidate_count:number|null,publication_id:number|null};
type Source={dataset:string,row_key:string,revision:number,source_id:string,source_row:number,source_sha:string,body_sha:string};
type ScopeBinding={onboarding_version:number,scope_sha:string,intake_sha:string,expires_ms:number};
type ScopedJob=ScopeBinding&{tenant_id:string,job_id:number,fingerprint:string};
type ScopeReader=(tenant:string,actor:string)=>ScopeBinding;
type Result={candidate_count:number,publication_id:number|null};
type Run=(tenant:string,actor:string,asOf:string)=>Result;
const SHA=(v:string)=>createHash('sha256').update(v).digest('hex'),MAX_ATTEMPTS=3,LEASE_MS=120000,MAX_PENDING=25,MAX_DELAY=7*86400000;
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const epoch=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const mode=(v:unknown):v is Mode=>v==='dry_run'||v==='publish_sample';
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const pending=(e:Event)=>['queued','running','retry_wait'].includes(e.state);
export class JobError extends Error{status:number;constructor(status:number,code:string){super(code);this.status=status}}
export class JobBlocked extends Error{code:Code;constructor(code:Code){super(code);this.code=code}}
const fail=(status:number,code:string):never=>{throw new JobError(status,code)};
const eligible=(db:DatabaseSync,t:string,a:string)=>ADMINS[t as Tenant]===a&&!!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.role='customer_admin' AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1").get(t,a);
const actor=(db:DatabaseSync,t:string,a:string)=>{if(!eligible(db,t,a))fail(403,'JOB_ADMIN_REQUIRED')};
const torontoDate=(n:number)=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(n)).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day};
function capture(db:DatabaseSync,t:string){
 const rows=db.prepare('SELECT r.dataset,r.row_key,r.revision,r.source_id,r.source_row,r.body,s.sha256 FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id AND s.dataset=r.dataset WHERE r.tenant_id=? AND r.revision=(SELECT max(x.revision) FROM canonical_rows x WHERE x.tenant_id=r.tenant_id AND x.dataset=r.dataset AND x.row_key=r.row_key) ORDER BY r.dataset,r.row_key LIMIT 10001').all(t);
 if(rows.length>10000)fail(413,'JOB_SOURCE_LIMIT');
 const refs=rows.map(r=>({dataset:String(r.dataset),row_key:String(r.row_key),revision:Number(r.revision),source_id:String(r.source_id),source_row:Number(r.source_row),source_sha:String(r.sha256),body_sha:SHA(String(r.body))}));
 const json=JSON.stringify(refs);if(Buffer.byteLength(json)>1048576)fail(413,'JOB_SOURCE_LIMIT');
 return {json,sha:SHA(json)};
}
function history(db:DatabaseSync,t:string,j:number){return db.prepare('SELECT * FROM reconcile_job_events WHERE tenant_id=? AND job_id=? ORDER BY version').all(t,j) as unknown as Event[]}
function event(db:DatabaseSync,t:string,j:number){const e=db.prepare('SELECT * FROM reconcile_job_events WHERE tenant_id=? AND job_id=? ORDER BY version DESC LIMIT 1').get(t,j) as unknown as Event|undefined;if(!e)fail(422,'JOB_EVENT_MISSING');return e}
function job(db:DatabaseSync,t:string,j:unknown){if(!id(j))fail(400,'INVALID_JOB_ID');const r=db.prepare('SELECT * FROM reconcile_jobs WHERE tenant_id=? AND id=?').get(t,j) as unknown as Job|undefined;if(!r)fail(404,'NOT_FOUND');return r}
const schedule=(db:DatabaseSync,t:string)=>db.prepare('SELECT * FROM reconcile_job_schedules WHERE tenant_id=? ORDER BY version DESC LIMIT 1').get(t) as unknown as Schedule|undefined;
const activeJobs=(db:DatabaseSync,t:string)=>db.prepare("SELECT j.* FROM reconcile_jobs j JOIN reconcile_job_events e ON e.tenant_id=j.tenant_id AND e.job_id=j.id AND e.version=(SELECT max(x.version) FROM reconcile_job_events x WHERE x.tenant_id=j.tenant_id AND x.job_id=j.id) WHERE j.tenant_id=? AND e.state IN ('queued','running','retry_wait') ORDER BY e.available_ms,j.id").all(t) as unknown as Job[];
function append(db:DatabaseSync,j:Job,state:State,attempt:number,now:number,fields:Partial<Pick<Event,'available_ms'|'lease_until_ms'|'error_code'|'candidate_count'|'publication_id'>>={}){
 const prior=db.prepare('SELECT max(version) AS v FROM reconcile_job_events WHERE tenant_id=? AND job_id=?').get(j.tenant_id,j.id)?.v;
 const e:Event={tenant_id:j.tenant_id,job_id:j.id,version:Number(prior??0)+1,state,attempt,created_ms:now,available_ms:null,lease_until_ms:null,error_code:null,candidate_count:null,publication_id:null,...fields};
 db.prepare('INSERT INTO reconcile_job_events VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(e.tenant_id,e.job_id,e.version,e.state,e.attempt,e.created_ms,e.available_ms,e.lease_until_ms,e.error_code,e.candidate_count,e.publication_id);return e;
}
const controlledMode=(db:DatabaseSync)=>Number(db.prepare('PRAGMA user_version').get()?.user_version)>=16&&!!db.prepare('SELECT 1 FROM controlled_portal_mode').get();
function binding(db:DatabaseSync,j:Job){return db.prepare('SELECT * FROM controlled_job_scopes WHERE tenant_id=? AND job_id=?').get(j.tenant_id,j.id) as unknown as ScopedJob|undefined}
function fingerprint(j:Job,b:ScopeBinding){
 return SHA(JSON.stringify({schema:1,tenant_id:j.tenant_id,job_id:j.id,request_key:j.request_key,created_by:j.created_by,created_ms:j.created_ms,due_ms:j.due_ms,mode:j.mode,as_of:j.as_of,source_sha:j.source_sha,onboarding_version:b.onboarding_version,scope_sha:b.scope_sha,intake_sha:b.intake_sha,expires_ms:b.expires_ms}));
}
function scopeIntegrity(db:DatabaseSync,j:Job,b:ScopedJob){
 const historical=db.prepare("SELECT created_ms,scope_sha,intake_sha,expires_ms FROM onboarding_events WHERE tenant_id=? AND version=? AND state='intake_verified'").get(j.tenant_id,b.onboarding_version);
 return !!historical&&b.tenant_id===j.tenant_id&&b.job_id===j.id&&j.schedule_version===null&&id(b.onboarding_version)&&epoch(b.expires_ms)&&hash(b.scope_sha)&&hash(b.intake_sha)&&b.scope_sha===historical.scope_sha&&b.intake_sha===historical.intake_sha&&b.expires_ms===historical.expires_ms&&j.created_ms>=Number(historical.created_ms)&&j.created_ms<b.expires_ms&&j.due_ms>=Number(historical.created_ms)&&j.due_ms<b.expires_ms&&b.fingerprint===fingerprint(j,b);
}
function view(db:DatabaseSync,j:Job){const e=event(db,j.tenant_id,j.id),b=binding(db,j);return {id:j.id,mode:j.mode,as_of:j.as_of,due_ms:j.due_ms,source_sha256:j.source_sha,schedule_version:j.schedule_version,skipped_slots:j.skipped_slots,created_ms:j.created_ms,version:e.version,state:e.state,attempt:e.attempt,max_attempts:MAX_ATTEMPTS,available_ms:e.available_ms,lease_until_ms:e.lease_until_ms,error_code:e.error_code,candidate_count:e.candidate_count,publication_id:e.publication_id,...(b?{scope_version:b.onboarding_version,scope_expires_ms:b.expires_ms,scope_fingerprint:b.fingerprint}:{})}}
function insert(db:DatabaseSync,t:string,a:string,key:string,m:Mode,asOf:string,due:number,now:number,sv:number|null,skipped:number,scope?:ScopeBinding){
 if(activeJobs(db,t).length>=MAX_PENDING)fail(409,'JOB_QUEUE_LIMIT');
 const src=capture(db,t),j=Number(db.prepare('INSERT INTO reconcile_jobs(tenant_id,request_key,mode,as_of,due_ms,source_refs_json,source_sha,schedule_version,skipped_slots,created_by,created_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(t,key,m,asOf,due,src.json,src.sha,sv,skipped,a,now).lastInsertRowid);
 const row=job(db,t,j);
 if(scope)db.prepare('INSERT INTO controlled_job_scopes VALUES(?,?,?,?,?,?,?)').run(t,j,scope.onboarding_version,scope.scope_sha,scope.intake_sha,scope.expires_ms,fingerprint(row,scope));
 append(db,row,'queued',0,now,{available_ms:due});return row;
}
const scheduleView=(s:Schedule|undefined)=>s?{version:s.version,enabled:s.enabled===1,mode:s.mode,interval_minutes:s.interval_minutes,first_due_ms:s.first_due_ms,created_ms:s.created_ms}:{version:0,enabled:false,mode:'dry_run',interval_minutes:60,first_due_ms:null,created_ms:null};
function publicationMatches(db:DatabaseSync,j:Job,publicationId:number,count:number){
 const p=db.prepare('SELECT p.as_of,r.snapshot_json,r.snapshot_sha,(SELECT sum(finding_count) FROM reconciliation_runs x WHERE x.tenant_id=p.tenant_id AND x.id IN(p.procurement_id,p.operations_id,p.customs_finance_id,p.cost_audit_id)) AS n FROM portal_publications p JOIN reconciliation_runs r ON r.tenant_id=p.tenant_id AND r.id=p.cost_audit_id WHERE p.tenant_id=? AND p.id=?').get(j.tenant_id,publicationId);
 if(!p||p.as_of!==j.as_of||p.n!==count||SHA(String(p.snapshot_json))!==p.snapshot_sha)return false;
 const entries=JSON.parse(String(p.snapshot_json));
 if(!Array.isArray(entries))return false;
 const refs=entries.map(e=>({dataset:e.dataset,row_key:e.row_key,revision:e.revision,source_id:e.source_id,source_row:e.source_row,source_sha:e.source_sha256,body_sha:e.body_sha256})).sort((a,b)=>a.dataset<b.dataset?-1:a.dataset>b.dataset?1:a.row_key<b.row_key?-1:a.row_key>b.row_key?1:0);
 return JSON.stringify(refs)===j.source_refs_json;
}
function retryEvent(db:DatabaseSync,j:Job,e:Event,code:Code,now:number){
 const retry=(code==='PROCESSING_ERROR'||code==='LEASE_EXPIRED')&&e.attempt<MAX_ATTEMPTS;
 return append(db,j,retry?'retry_wait':'failed',e.attempt,now,{error_code:code,...(retry?{available_ms:now+(e.attempt===1?60000:300000)}:{})});
}
export function createReconciliationJobs(db:DatabaseSync,run:Run,clock=Date.now,readScope?:ScopeReader){
 const scoped=controlledMode(db);
 if(scoped!==!!readScope)throw Error('Controlled job policy must match persistent fixture mode');
 function requireCurrent(t:string,a:string):ScopeBinding{
  try{const b=readScope!(t,a),latest=db.prepare('SELECT version,state,scope_sha,intake_sha,expires_ms FROM onboarding_events WHERE tenant_id=? ORDER BY version DESC LIMIT 1').get(t);if(!id(b.onboarding_version)||!hash(b.scope_sha)||!hash(b.intake_sha)||!epoch(b.expires_ms)||clock()>=b.expires_ms||!latest||latest.state!=='intake_verified'||latest.version!==b.onboarding_version||latest.scope_sha!==b.scope_sha||latest.intake_sha!==b.intake_sha||latest.expires_ms!==b.expires_ms)throw Error();return b}
  catch{fail(409,'CONTROLLED_JOB_SCOPE_REQUIRED')}
 }
 function scopeMatches(j:Job){
  if(!scoped)return true;
  const b=binding(db,j);if(!b||!scopeIntegrity(db,j,b)||clock()>=b.expires_ms)return false;
  try{const current=requireCurrent(j.tenant_id,j.created_by);return current.onboarding_version===b.onboarding_version&&current.scope_sha===b.scope_sha&&current.intake_sha===b.intake_sha&&current.expires_ms===b.expires_ms}catch{return false}
 }
 function list(t:string,a:string,beforeId?:number){
  // Active work is always pinned, and each history page uses a strict exclusive terminal ID.
  // A deferred snapshot keeps the active count, page and cursor coherent without reserving a writer.
  const read=()=>{
   actor(db,t,a);if(beforeId!==undefined&&!id(beforeId))fail(400,'INVALID_JOB_QUERY');
   const active=activeJobs(db,t).sort((a,b)=>b.id-a.id);
   if(active.length>MAX_PENDING)fail(422,'JOB_QUEUE_LIMIT_INTEGRITY');
   const limit=50-active.length;
   const candidates=db.prepare("SELECT j.* FROM reconcile_jobs j JOIN reconcile_job_events e ON e.tenant_id=j.tenant_id AND e.job_id=j.id AND e.version=(SELECT max(x.version) FROM reconcile_job_events x WHERE x.tenant_id=j.tenant_id AND x.job_id=j.id) WHERE j.tenant_id=? AND e.state IN ('succeeded','failed','cancelled') AND (? IS NULL OR j.id<?) ORDER BY j.id DESC LIMIT ?").all(t,beforeId??null,beforeId??null,limit+1) as unknown as Job[];
   const finished=candidates.slice(0,limit),jobs=[...active,...finished].map(j=>view(db,j));
   return {fixture_only:true,server_ms:clock(),schedule:scheduleView(schedule(db,t)),jobs,pending:active.length,older_finished_before_id:candidates.length>limit?finished[finished.length-1].id:null};
  };
  if(db.isTransaction)return read();
  db.exec('BEGIN');
  try{const result=read();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 }
 function enqueue(t:string,a:string,input:Record<string,unknown>){
  actor(db,t,a);const now=clock(),{request_id,mode:m,as_of:asOf,due_ms:due}=input;
  if(!uuid(request_id)||!mode(m)||typeof asOf!=='string'||!validCell('date',asOf)||!epoch(due))fail(400,'INVALID_JOB_REQUEST');
  return transaction(db,()=>{
   const scope=scoped?requireCurrent(t,a):undefined;
   if(scope){const approved=db.prepare('SELECT created_ms FROM onboarding_events WHERE tenant_id=? AND version=?').get(t,scope.onboarding_version);if(!approved||now<Number(approved.created_ms)||due<Number(approved.created_ms)||due>=scope.expires_ms)fail(409,'CONTROLLED_JOB_DUE_OUTSIDE_SCOPE')}
   const prior=db.prepare('SELECT * FROM reconcile_jobs WHERE tenant_id=? AND request_key=?').get(t,request_id) as unknown as Job|undefined;
   if(prior){if(prior.mode!==m||prior.as_of!==asOf||prior.due_ms!==due||!scopeMatches(prior))fail(409,'JOB_REQUEST_CONFLICT');return {...view(db,prior),duplicate:true}}
   // An immediate request may arrive slightly after the displayed server time.
   if(due<now-300000||due>now+MAX_DELAY)fail(400,'JOB_DUE_RANGE');
   return {...view(db,insert(db,t,a,request_id,m,asOf,due,now,null,0,scope)),duplicate:false};
  });
 }
 function configure(t:string,a:string,input:Record<string,unknown>){
  actor(db,t,a);if(scoped)fail(409,'CONTROLLED_RECURRING_DISABLED');const now=clock(),{expected_version:v,enabled,mode:m,interval_minutes:interval,first_due_ms:due}=input;
  if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||typeof enabled!=='boolean'||!mode(m)||(interval!==60&&interval!==1440)||!epoch(due))fail(400,'INVALID_SCHEDULE');
  return transaction(db,()=>{
   const prev=schedule(db,t);if((prev?.version??0)!==v)fail(409,'STALE_SCHEDULE_VERSION');
   if(enabled&&(due<now-300000||due>now+MAX_DELAY))fail(400,'SCHEDULE_DUE_RANGE');
   if(!enabled&&(!prev||!prev.enabled))return scheduleView(prev);
   db.prepare('INSERT INTO reconcile_job_schedules VALUES(?,?,?,?,?,?,?,?)').run(t,v+1,enabled?1:0,m,interval,due,a,now);
   return scheduleView(schedule(db,t));
  });
 }
 function materialize(t:string,a:string){
  actor(db,t,a);if(scoped)return null;const now=clock();
  return transaction(db,()=>{
   const s=schedule(db,t);if(!s?.enabled||s.first_due_ms>now)return null;
   const step=s.interval_minutes*60000,slot=s.first_due_ms+Math.floor((now-s.first_due_ms)/step)*step;
   const last=db.prepare('SELECT max(due_ms) AS n FROM reconcile_jobs WHERE tenant_id=? AND schedule_version=?').get(t,s.version)?.n;
   if(last!==null&&last!==undefined&&Number(last)>=slot)return null;
   if(activeJobs(db,t).length>=MAX_PENDING)return null;
   const previous=last===null||last===undefined?s.first_due_ms-step:Number(last),skipped=Math.max(0,Math.floor((slot-previous)/step)-1);
   return view(db,insert(db,t,a,'schedule:'+s.version+':'+slot,s.mode,torontoDate(slot),slot,now,s.version,skipped));
  });
 }
 function claim(t:string,a:string){
  actor(db,t,a);const now=clock();
  return transaction(db,()=>{
   for(const j of activeJobs(db,t)){
    const e=event(db,t,j.id);if(e.state!=='running')continue;
    if(e.lease_until_ms!>now)return null;retryEvent(db,j,e,scopeMatches(j)?'LEASE_EXPIRED':'AUTHORIZATION_REVOKED',now);
   }
   const chosen=activeJobs(db,t).map(j=>({j,e:event(db,t,j.id)})).find(({e})=>(e.state==='queued'||e.state==='retry_wait')&&e.available_ms!<=now);
   if(!chosen)return null;
   const {j,e}=chosen;if(e.attempt>=MAX_ATTEMPTS)fail(422,'INVALID_JOB_ATTEMPT');
   const deniedCode:Code|null=!scopeMatches(j)?'AUTHORIZATION_REVOKED':scoped&&capture(db,t).sha!==j.source_sha?'STALE_SOURCE_SNAPSHOT':null,claimed=append(db,j,'running',e.attempt+1,now,{lease_until_ms:now+LEASE_MS});
   if(deniedCode){const denied=retryEvent(db,j,claimed,deniedCode,now);return {job_id:j.id,version:denied.version}}
   return {job_id:j.id,version:claimed.version};
  });
 }
 function execute(t:string,a:string,claimRef:{job_id:number,version:number}){
  actor(db,t,a);const j=job(db,t,claimRef.job_id),initial=event(db,t,j.id);
  if(initial.state!=='running'||initial.version!==claimRef.version)return view(db,j);
  try{
   return transaction(db,()=>{
    const e=event(db,t,j.id);if(e.version!==claimRef.version||e.state!=='running'||e.lease_until_ms!<=clock())throw new JobBlocked('LEASE_EXPIRED');
    if(!eligible(db,t,j.created_by)||!scopeMatches(j))throw new JobBlocked('AUTHORIZATION_REVOKED');
    if(capture(db,t).sha!==j.source_sha)throw new JobBlocked('STALE_SOURCE_SNAPSHOT');
    const pub=db.prepare('SELECT as_of FROM portal_publications WHERE tenant_id=? ORDER BY id DESC LIMIT 1').get(t);
    if(j.mode==='publish_sample'&&pub&&String(pub.as_of)>j.as_of)throw new JobBlocked('STALE_REPORT_DATE');
    let result:Result;
    if(j.mode==='dry_run'){
     db.exec('SAVEPOINT fixture_job_preview');
     try{result=run(t,j.created_by,j.as_of)}finally{db.exec('ROLLBACK TO fixture_job_preview; RELEASE fixture_job_preview')}
     result={candidate_count:result.candidate_count,publication_id:null};
    }else result=run(t,j.created_by,j.as_of);
    if(!Number.isSafeInteger(result.candidate_count)||result.candidate_count<0||(j.mode==='publish_sample'&&(!id(result.publication_id)||!publicationMatches(db,j,result.publication_id,result.candidate_count))))throw Error('Invalid worker result');
    const finished=clock();if(!scopeMatches(j)||scoped&&finished>=binding(db,j)!.expires_ms)throw new JobBlocked('AUTHORIZATION_REVOKED');
    append(db,j,'succeeded',e.attempt,finished,result);return view(db,j);
   });
  }catch(err){
   // All reconciliation writes, including exception events/publication, rolled back. Persist only a sanitized failure.
   return transaction(db,()=>{
    const e=event(db,t,j.id);if(e.version!==claimRef.version||e.state!=='running')return view(db,j);
    const code=err instanceof JobBlocked?err.code:'PROCESSING_ERROR';
    retryEvent(db,j,e,code,clock());return view(db,j);
   });
  }
 }
 function tick(t:string,a:string){actor(db,t,a);const queued=materialize(t,a),claimed=claim(t,a);return {materialized_job_id:queued?.id??null,processed:claimed?execute(t,a,claimed):null}}
 function control(t:string,a:string,jid:unknown,version:unknown,action:'cancel'|'retry'){
  actor(db,t,a);if(!id(version))fail(400,'INVALID_JOB_VERSION');
  return transaction(db,()=>{
   const j=job(db,t,jid),e=event(db,t,j.id);if(e.version!==version)fail(409,'STALE_JOB_VERSION');
   if(action==='cancel'){
    if(!['queued','retry_wait'].includes(e.state))fail(409,'JOB_NOT_CANCELLABLE');append(db,j,'cancelled',e.attempt,clock());
   }else{
    if(e.state!=='retry_wait'||e.attempt>=MAX_ATTEMPTS||!scopeMatches(j))fail(409,'JOB_NOT_RETRYABLE');
    append(db,j,'retry_wait',e.attempt,clock(),{available_ms:clock(),error_code:e.error_code});
   }
   return view(db,j);
  });
 }
 function timeline(t:string,a:string,jid:unknown){actor(db,t,a);const j=job(db,t,jid);return {id:j.id,events:history(db,t,j.id).map(({tenant_id,job_id,...e})=>e)}}
 return {list,enqueue,configure,materialize,claim,execute,tick,control,timeline};
}
export function validateReconciliationJobStorage(db:DatabaseSync){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<12)return;
 const schedules=db.prepare('SELECT * FROM reconcile_job_schedules ORDER BY tenant_id,version').all() as unknown as Schedule[],versions=new Map<string,number>();
 const hasBinding=Number(db.prepare('PRAGMA user_version').get()?.user_version)>=17,scoped=controlledMode(db);
 if(scoped&&schedules.length)fail(422,'CONTROLLED_RECURRING_DISABLED');
 if(hasBinding&&!scoped&&db.prepare('SELECT 1 FROM controlled_job_scopes LIMIT 1').get())fail(422,'CONTROLLED_JOB_MODE_MISMATCH');
 for(const s of schedules){if(ADMINS[s.tenant_id as Tenant]!==s.created_by||s.version!==(versions.get(s.tenant_id)??0)+1||!epoch(s.first_due_ms)||!epoch(s.created_ms))fail(422,'INVALID_JOB_SCHEDULE');versions.set(s.tenant_id,s.version)}
 const activeByTenant=new Map<string,number>();
 for(const j of db.prepare('SELECT * FROM reconcile_jobs ORDER BY id').all() as unknown as Job[]){
  const b=hasBinding?binding(db,j):undefined;
  if(scoped&&(!b||!scopeIntegrity(db,j,b)))fail(422,'CONTROLLED_JOB_SCOPE_INTEGRITY');
  if(ADMINS[j.tenant_id as Tenant]!==j.created_by||!validCell('date',j.as_of)||!hash(j.source_sha)||SHA(j.source_refs_json)!==j.source_sha||!epoch(j.due_ms)||!epoch(j.created_ms))fail(422,'JOB_SNAPSHOT_INTEGRITY');
  if(j.schedule_version===null?!uuid(j.request_key):j.request_key!=='schedule:'+j.schedule_version+':'+j.due_ms)fail(422,'JOB_REQUEST_INTEGRITY');
  if(j.schedule_version!==null){
   const s=schedules.find(s=>s.tenant_id===j.tenant_id&&s.version===j.schedule_version);
   if(!s||!s.enabled||s.mode!==j.mode||j.due_ms<s.first_due_ms||(j.due_ms-s.first_due_ms)%(s.interval_minutes*60000)!==0||torontoDate(j.due_ms)!==j.as_of)fail(422,'JOB_SCHEDULE_INTEGRITY');
  }
  const refs=JSON.parse(j.source_refs_json) as Source[];if(!Array.isArray(refs)||refs.length>10000)fail(422,'JOB_SNAPSHOT_INTEGRITY');
  const seen=new Set<string>();
  for(const r of refs){
   const k=JSON.stringify([r.dataset,r.row_key]);if(seen.has(k)||!Object.hasOwn(SCHEMAS,r.dataset)||!id(r.revision)||!id(r.source_row)||!hash(r.source_sha)||!hash(r.body_sha))fail(422,'JOB_SOURCE_INTEGRITY');seen.add(k);
   const actual=db.prepare('SELECT r.body,s.sha256 FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id AND s.dataset=r.dataset WHERE r.tenant_id=? AND r.dataset=? AND r.row_key=? AND r.revision=? AND r.source_id=? AND r.source_row=?').get(j.tenant_id,r.dataset,r.row_key,r.revision,r.source_id,r.source_row);
   if(!actual||actual.sha256!==r.source_sha||SHA(String(actual.body))!==r.body_sha)fail(422,'JOB_SOURCE_INTEGRITY');
  }
  const events=history(db,j.tenant_id,j.id);if(!events.length)fail(422,'JOB_EVENT_MISSING');
  if(pending(events[events.length-1])){const count=(activeByTenant.get(j.tenant_id)??0)+1;if(count>MAX_PENDING)fail(422,'JOB_QUEUE_LIMIT_INTEGRITY');activeByTenant.set(j.tenant_id,count)}
  for(const [i,e] of events.entries()){
   const p=events[i-1];if(e.version!==i+1||!epoch(e.created_ms))fail(422,'JOB_EVENT_INTEGRITY');
   if(!p){if(e.state!=='queued'||e.attempt!==0||e.available_ms!==j.due_ms)fail(422,'JOB_EVENT_INTEGRITY')}
   else{
    const permitted:Record<State,State[]>={queued:['running','cancelled'],running:['succeeded','failed','retry_wait'],retry_wait:['running','retry_wait','cancelled'],succeeded:[],failed:[],cancelled:[]};
    if(!permitted[p.state].includes(e.state)||e.attempt!==(p.attempt+(e.state==='running'?1:0)))fail(422,'JOB_EVENT_INTEGRITY');
   }
   if(e.state==='running'&&e.lease_until_ms!==e.created_ms+LEASE_MS||e.state==='retry_wait'&&(e.attempt>=MAX_ATTEMPTS||!['PROCESSING_ERROR','LEASE_EXPIRED'].includes(e.error_code!))||e.state==='succeeded'&&(j.mode==='dry_run'?e.publication_id!==null:e.publication_id===null))fail(422,'JOB_EVENT_INTEGRITY');
   if(b&&e.state==='succeeded'&&e.created_ms>=b.expires_ms)fail(422,'CONTROLLED_JOB_EXPIRED_SUCCESS');
   if(e.publication_id!==null&&!publicationMatches(db,j,e.publication_id,e.candidate_count!))fail(422,'JOB_PUBLICATION_INTEGRITY');
  }
 }
}
