// W09.B structured fixture-only request/reply. No uploads, notes, messages or source edits.
import type {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {SCHEMAS,type Dataset} from './contract.ts';
import {transaction} from './transaction.ts';
import type {Finding} from './rules/procurement.ts';
const scope={'TENANT-DEMO-A':{admin:'PORTAL_ADMIN_A',customer:'ALICE'},'TENANT-DEMO-B':{admin:'PORTAL_ADMIN_B',customer:'BOB'}} as const;
const kinds=['confirm_record','explain_discrepancy'] as const,responses=['matches_sample','correction_needed','unavailable'] as const;
type State='requested'|'responded'|'closed'|'cancelled';
type Request={tenant_id:string,id:string,issue_id:string,exception_version:number,dataset:Dataset,kind:typeof kinds[number],created_by:string,created_ms:number};
type Event={tenant_id:string,request_id:string,version:number,state:State,response:typeof responses[number]|null,actor_id:string,created_ms:number};
type Exception={tenant_id:string,issue_id:string,version:number,publication_id:number,run_id:string,finding_sha:string,state:string};
export class EvidenceRequestError extends Error{status:number;constructor(status:number,code:string){super(code);this.status=status}}
const fail=(status:number,code:string):never=>{throw new EvidenceRequestError(status,code)};
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const epoch=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
function persona(t:string){if(!Object.hasOwn(scope,t))fail(403,'EVIDENCE_SCOPE_DENIED');return scope[t as keyof typeof scope]}
function guard(db:DatabaseSync,t:string,a:string,role?:'admin'|'customer'){
 const p=persona(t);if((role?a!==p[role]:a!==p.admin&&a!==p.customer)||!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role='customer_admin'").get(t,a))fail(403,'EVIDENCE_SCOPE_DENIED');return p;
}
const exception=(db:DatabaseSync,t:string,i:string,v?:number)=>db.prepare('SELECT tenant_id,issue_id,version,publication_id,run_id,finding_sha,state FROM exception_events WHERE tenant_id=? AND issue_id=?'+(v===undefined?' ORDER BY version DESC LIMIT 1':' AND version=?')).get(t,i,...(v===undefined?[]:[v])) as unknown as Exception|undefined;
function finding(db:DatabaseSync,e:Exception):Finding{
 const raw=db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? AND issue_id=?').get(e.tenant_id,e.run_id,e.issue_id)?.finding_json;
 if(typeof raw!=='string'||sha(raw)!==e.finding_sha)fail(422,'EVIDENCE_FINDING_INTEGRITY');return JSON.parse(raw);
}
const active=(e:Exception|undefined)=>!!e&&!['reviewed','not_in_current_report'].includes(e.state);
const same=(db:DatabaseSync,e:Exception)=>{const current=exception(db,e.tenant_id,e.issue_id);return active(current)&&current!.publication_id===e.publication_id&&current!.finding_sha===e.finding_sha};
const events=(db:DatabaseSync,t:string,id:string)=>db.prepare('SELECT * FROM evidence_request_events WHERE tenant_id=? AND request_id=? ORDER BY version').all(t,id) as unknown as Event[];
const requests=(db:DatabaseSync,t:string)=>db.prepare('SELECT * FROM evidence_requests WHERE tenant_id=? ORDER BY created_ms DESC,id LIMIT 100').all(t) as unknown as Request[];
const getRequest=(db:DatabaseSync,t:string,id:unknown)=>{if(!uuid(id))fail(400,'INVALID_EVIDENCE_REQUEST_ID');const r=db.prepare('SELECT * FROM evidence_requests WHERE tenant_id=? AND id=?').get(t,id) as unknown as Request|undefined;if(!r)fail(404,'NOT_FOUND');return r};
const terminal=(s:State)=>s==='closed'||s==='cancelled';
const datasets=(f:Finding)=>[...new Set(f.evidence.map(e=>e.dataset))].sort();
function append(db:DatabaseSync,e:Event){
 db.prepare('INSERT INTO evidence_request_events VALUES(?,?,?,?,?,?,?)').run(e.tenant_id,e.request_id,e.version,e.state,e.response,e.actor_id,e.created_ms);
 db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(e.tenant_id,e.actor_id,'fixture_evidence_'+e.state,e.request_id);
}
function render(db:DatabaseSync,r:Request){
 const e=exception(db,r.tenant_id,r.issue_id,r.exception_version);if(!e)fail(422,'EVIDENCE_REQUEST_INTEGRITY');const f=finding(db,e),history=events(db,r.tenant_id,r.id),last=history.at(-1);if(!last)fail(422,'EVIDENCE_REQUEST_INTEGRITY');const p=persona(r.tenant_id);
 return {id:r.id,issue_id:r.issue_id,title:f.title,layer:f.layer,dataset:r.dataset,kind:r.kind,publication_id:e.publication_id,version:last.version,state:last.state,current:same(db,e),created_ms:r.created_ms,history:history.map(h=>({version:h.version,state:h.state,response:h.response,role:h.actor_id===p.admin?'admin':'customer',created_ms:h.created_ms}))};
}
export function createEvidenceRequests(db:DatabaseSync,clock=Date.now){
 function view(t:string,a:string){
  const p=guard(db,t,a),admin=a===p.admin;
  const candidates=admin?(db.prepare('SELECT tenant_id,issue_id,version,publication_id,run_id,finding_sha,state FROM exception_events e WHERE tenant_id=? AND version=(SELECT max(version) FROM exception_events x WHERE x.tenant_id=e.tenant_id AND x.issue_id=e.issue_id) ORDER BY issue_id').all(t) as unknown as Exception[]).filter(active).map(e=>{const f=finding(db,e);return {issue_id:e.issue_id,version:e.version,title:f.title,layer:f.layer,datasets:datasets(f)}}):[];
  return {fixture_only:true,external_delivery:false,mode:admin?'admin':'customer',requests:requests(db,t).map(r=>render(db,r)),candidates};
 }
 function create(t:string,a:string,input:Record<string,unknown>){
  guard(db,t,a,'admin');const {issue_id,expected_version,dataset,kind}=input;
  if(!hex(issue_id)||!positive(expected_version)||typeof dataset!=='string'||!Object.hasOwn(SCHEMAS,dataset)||!kinds.includes(kind as any))fail(400,'INVALID_EVIDENCE_REQUEST');
  return transaction(db,()=>{
   const e=exception(db,t,issue_id);if(!e)fail(404,'NOT_FOUND');
   if(e.version!==expected_version||!active(e))fail(409,'STALE_EVIDENCE_FINDING');
   const f=finding(db,e);if(!datasets(f).includes(dataset as Dataset))fail(400,'EVIDENCE_DATASET_OUTSIDE_FINDING');
   const old=db.prepare("SELECT r.id FROM evidence_requests r JOIN exception_events x ON x.tenant_id=r.tenant_id AND x.issue_id=r.issue_id AND x.version=r.exception_version JOIN evidence_request_events v ON v.tenant_id=r.tenant_id AND v.request_id=r.id WHERE r.tenant_id=? AND r.issue_id=? AND r.dataset=? AND r.kind=? AND x.publication_id=? AND v.version=(SELECT max(z.version) FROM evidence_request_events z WHERE z.tenant_id=r.tenant_id AND z.request_id=r.id) AND v.state IN ('requested','responded')").get(t,issue_id,dataset,String(kind),e.publication_id);
   if(old)fail(409,'EVIDENCE_REQUEST_ALREADY_OPEN');
   const now=clock();if(!epoch(now))fail(400,'INVALID_EVIDENCE_CLOCK');const id=randomUUID();
   db.prepare('INSERT INTO evidence_requests VALUES(?,?,?,?,?,?,?,?)').run(t,id,issue_id,expected_version,dataset,String(kind),a,now);
   append(db,{tenant_id:t,request_id:id,version:1,state:'requested',response:null,actor_id:a,created_ms:now});return render(db,getRequest(db,t,id));
  });
 }
 function change(t:string,a:string,action:'respond'|'close'|'cancel',input:Record<string,unknown>){
  guard(db,t,a,action==='respond'?'customer':'admin');
  return transaction(db,()=>{
   const r=getRequest(db,t,input.id),h=events(db,t,r.id),last=h.at(-1);if(!last)fail(422,'EVIDENCE_REQUEST_INTEGRITY');
   if(!positive(input.expected_version))fail(400,'INVALID_EVIDENCE_VERSION');
   if(input.expected_version!==last.version||terminal(last.state))fail(409,'STALE_EVIDENCE_REQUEST');
   const e=exception(db,t,r.issue_id,r.exception_version);if(!e)fail(422,'EVIDENCE_REQUEST_INTEGRITY');
   if(action!=='cancel'&&!same(db,e))fail(409,'STALE_EVIDENCE_FINDING');
   if(action==='respond'&&(last.state!=='requested'||!responses.includes(input.response as any)))fail(400,'INVALID_EVIDENCE_RESPONSE');
   if(action==='close'&&last.state!=='responded')fail(409,'EVIDENCE_RESPONSE_REQUIRED');
   const now=clock();if(!epoch(now)||now<last.created_ms)fail(409,'EVIDENCE_CLOCK_REVERSED');
   append(db,{tenant_id:t,request_id:r.id,version:last.version+1,state:action==='respond'?'responded':action==='close'?'closed':'cancelled',response:action==='respond'?input.response as Event['response']:null,actor_id:a,created_ms:now});return render(db,r);
  });
 }
 return {view,create,change};
}
export function validateEvidenceRequestStorage(db:DatabaseSync){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<14)return;
 for(const r of db.prepare('SELECT * FROM evidence_requests').all() as unknown as Request[]){
  const p=persona(r.tenant_id),e=exception(db,r.tenant_id,r.issue_id,r.exception_version),h=events(db,r.tenant_id,r.id);
  if(!uuid(r.id)||!e||!active(e)||!datasets(finding(db,e)).includes(r.dataset)||r.created_by!==p.admin||!epoch(r.created_ms)||!h.length||!kinds.includes(r.kind))fail(422,'EVIDENCE_REQUEST_INTEGRITY');
  let prev:Event|undefined;
  for(const x of h){if(x.version!==(prev?.version??0)+1||!epoch(x.created_ms)||x.created_ms<(prev?.created_ms??r.created_ms)||x.actor_id!==(x.state==='responded'?p.customer:p.admin)||(x.state==='responded'?!responses.includes(x.response as any):x.response!==null)||(!prev?x.state!=='requested'||x.created_ms!==r.created_ms:terminal(prev.state)||x.state==='requested'||x.state==='responded'&&prev.state!=='requested'||x.state==='closed'&&prev.state!=='responded'))fail(422,'EVIDENCE_REQUEST_INTEGRITY');prev=x}
 }
}
