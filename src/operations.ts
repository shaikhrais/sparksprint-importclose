// W09.A: read-only, scoped, sanitized operational projection. Never expose raw audit targets,
// user IDs, source identifiers, lease tokens, payloads or provider errors.
import type {DatabaseSync} from 'node:sqlite';
const personas={'TENANT-DEMO-A':{admin:'PORTAL_ADMIN_A',customer:'ALICE'},'TENANT-DEMO-B':{admin:'PORTAL_ADMIN_B',customer:'BOB'}} as const;
const categories:Record<string,string>={
 fixture_onboarding_proposed:'scope_proposed',fixture_onboarding_authorized:'scope_authorized',fixture_onboarding_accepted:'scope_accepted',fixture_onboarding_intake_verified:'intake_verified',fixture_onboarding_revoked:'scope_revoked',
 fixture_evidence_requested:'evidence_requested',fixture_evidence_responded:'evidence_responded',fixture_evidence_closed:'evidence_closed',fixture_evidence_cancelled:'evidence_cancelled',
 fixture_report_published:'report_published',fixture_review_export_released:'report_released',fixture_review_export_receipt:'report_receipt',
 fixture_pilot_scope_request:'pilot_scope_requested',fixture_pilot_scope_draft_quote:'pilot_quote_drafted',fixture_pilot_scope_acknowledge:'pilot_quote_receipt',fixture_pilot_scope_withdraw:'pilot_scope_withdrawn',
 fixture_candidate_review:'candidate_review',fixture_ocr_reviewed:'document_review',fixture_ocr_imported:'document_intake',fixture_extraction_reviewed:'document_review'
};
const customerVisible=new Set(['evidence_requested','evidence_responded','evidence_closed','evidence_cancelled','scope_proposed','scope_authorized','scope_accepted','intake_verified','scope_revoked','pilot_scope_requested','pilot_quote_drafted','pilot_quote_receipt','pilot_scope_withdrawn','report_published','report_released','report_receipt']);
const customerOperations=Object.entries(categories).filter(([,category])=>customerVisible.has(category)).map(([operation])=>operation);
const states=['queued','running','retry_wait','succeeded','failed','cancelled'] as const;
const ingestionStates=['queued','running','succeeded','rejected','dead'] as const;
function time(value:unknown){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))return null;const n=Date.parse(value.replace(' ','T')+'Z');return Number.isFinite(n)?new Date(n).toISOString():null}
function safeDate(v:unknown){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:null}
function count(db:DatabaseSync,table:string,t:string){return Number(db.prepare('SELECT count(*) n FROM '+table+' WHERE tenant_id=?').get(t)?.n??0)}
export class OperationsError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
export function operationsView(db:DatabaseSync,t:string,user:string,mode:'admin'|'customer',onboarding:{state:string,source_count:number,intake_verified:boolean},now=Date.now(),jobNow=now,automaticWorker=false){
 const p=personas[t as keyof typeof personas];
 if(!Object.hasOwn(personas,t)||p[mode]!==user||!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role='customer_admin'").get(t,user))throw new OperationsError(403,'OPERATIONS_SCOPE_DENIED');
 const base={fixture_only:true,mode,live_monitoring:false,onboarding:{state:onboarding.state,expected_sources:onboarding.source_count,intake_verified:onboarding.intake_verified},publication:{count:count(db,'portal_publications',t),latest_as_of:safeDate(db.prepare('SELECT as_of FROM portal_publications WHERE tenant_id=? ORDER BY id DESC LIMIT 1').get(t)?.as_of)},approved_reports:count(db,'review_exports',t)};
 // Bounded, deterministic tenant-scoped journal. Customer sees only selected public milestones.
 // Filter access scope before the limit: unrelated internal or denied events cannot crowd out customer milestones.
 const customerFilter=mode==='customer'?" AND outcome='allowed' AND operation IN ("+customerOperations.map(()=>'?').join(',')+")":'';
 const activity=db.prepare('SELECT operation,outcome,occurred_at,actor_id FROM audit_events WHERE tenant_id=?'+customerFilter+' ORDER BY id DESC LIMIT 250').all(t,...(mode==='customer'?customerOperations:[])).flatMap(r=>{
  const category=Object.hasOwn(categories,String(r.operation))?categories[String(r.operation)]:'internal_activity';
  const occurred_at=time(r.occurred_at);
  if(!occurred_at||mode==='customer'&&(!customerVisible.has(category)||r.outcome!=='allowed'))return [];
  return [{category,occurred_at,outcome:r.outcome==='allowed'?'allowed':'denied',role:r.actor_id===p.admin?'admin':r.actor_id===p.customer?'customer':'system'}];
 }).slice(0,50);
 if(mode==='customer')return {...base,activity};
 const jobs=Object.fromEntries(states.map(s=>[s,0])) as Record<(typeof states)[number],number>,ingestion=Object.fromEntries(ingestionStates.map(s=>[s,0])) as Record<(typeof ingestionStates)[number],number>;
 let expired_job_leases=0,expired_ingestion_leases=0,due_reconciliation=0;
 const latest=db.prepare("SELECT e.state,e.available_ms,e.lease_until_ms,j.due_ms FROM reconcile_jobs j JOIN reconcile_job_events e ON e.tenant_id=j.tenant_id AND e.job_id=j.id WHERE j.tenant_id=? AND e.version=(SELECT max(x.version) FROM reconcile_job_events x WHERE x.tenant_id=j.tenant_id AND x.job_id=j.id)").all(t);
 for(const r of latest){const s=r.state as keyof typeof jobs;if(Object.hasOwn(jobs,s))jobs[s]++;if(s==='running'&&Number(r.lease_until_ms)<=jobNow)expired_job_leases++;if((s==='queued'||s==='retry_wait')&&Number(r.available_ms)<=jobNow&&Number(r.due_ms)<=jobNow)due_reconciliation++}
 for(const r of db.prepare('SELECT state,lease_until_ms FROM ingestion_jobs WHERE tenant_id=?').all(t)){const s=r.state as keyof typeof ingestion;if(Object.hasOwn(ingestion,s))ingestion[s]++;if(s==='running'&&Number(r.lease_until_ms)<=now)expired_ingestion_leases++}
 const schedule=db.prepare('SELECT enabled FROM reconcile_job_schedules WHERE tenant_id=? ORDER BY version DESC LIMIT 1').get(t);
 return {...base,activity,health:{reconciliation_jobs:jobs,ingestion_jobs:ingestion,expired_job_leases,expired_ingestion_leases,due_reconciliation,automatic_worker:automaticWorker,schedule_enabled:schedule?.enabled===1,requires_attention:expired_job_leases+expired_ingestion_leases+jobs.failed+ingestion.rejected+ingestion.dead>0,backup_status:'not_inferred_from_dashboard'}};
}
