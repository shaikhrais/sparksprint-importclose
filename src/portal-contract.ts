// W23: local fixture portal API registry. No live server URL, data, or credentials.
type Schema=Record<string,unknown>;
type Access='public'|'both'|'admin'|'customer';
type Route={method:'GET'|'POST',path:string,access:Access,summary:string,query:Record<string,Schema>,queryError:string,body?:Schema,maxBytes?:number,success:Schema,media?:Record<string,Schema>,replay?:string};
const str:Schema={type:'string'},bool:Schema={type:'boolean'},num:Schema={type:'integer'},id:Schema={type:'integer',minimum:1},ver:Schema={type:'integer',minimum:0},epoch:Schema={type:'integer',minimum:0},nullableId:Schema={type:['integer','null']},date:Schema={type:'string',format:'date',example:'2026-12-23'},digest:Schema={type:'string',pattern:'^[a-f0-9]{64}$'},qId:Schema={type:'string',pattern:'^\\d{1,12}$'},issue:Schema={type:'string',pattern:'^[a-f0-9]{32}$'},fixture:Schema={const:true},domain:Schema={type:'object',additionalProperties:true,description:'Version-specific domain record; inspect the synthetic response for its nested fields.'};
const en=(...values:(string|number)[]):Schema=>({type:typeof values[0]==='number'?'integer':'string',enum:values});
const arr=(items:Schema):Schema=>({type:'array',items});
const shape=(properties:Record<string,Schema>,optional:Record<string,Schema>={},open=false):Schema=>({type:'object',properties:{...properties,...optional},required:Object.keys(properties),additionalProperties:open});
const envelope=(properties:Record<string,Schema>,optional:Record<string,Schema>={})=>shape(properties,optional);
const ref=(name:string):Schema=>({'$ref':'#/components/schemas/'+name});
const dataset=en('invoices','receipts','customs'),jobMode=en('dry_run','publish_sample'),reason={type:'string',minLength:8,maxLength:250},reviewState=en('reviewed','needs_evidence','reopened'),jobControl={job_id:id,expected_version:id};
const reviewDecision=shape({field:str,value:{type:'string',minLength:1,maxLength:128},reason:{type:'string',maxLength:250,description:'At least 8 trimmed characters for a correction or low-confidence field.'},verified_against_image:fixture});
const routes:Route[]=[];
function get(path:string,access:Access,summary:string,success:Schema,query:Record<string,Schema>={},queryError='UNEXPECTED_FIELDS',media?:Record<string,Schema>){routes.push({method:'GET',path,access,summary,query,queryError,success,media})}
function post(path:string,access:Access,summary:string,fields:Record<string,Schema>,success:Schema,replay?:string,maxBytes=2048){routes.push({method:'POST',path,access,summary,query:{},queryError:'UNEXPECTED_FIELDS',body:shape(fields),maxBytes,success,replay})}
get('/api/openapi.json','public','Read the local API contract',domain);
post('/api/session','public','Sign in as an explicitly fictional persona',{persona:en('customer-a','customer-b','admin-a','admin-b')},envelope({mode:en('admin','customer'),tenant_name:str}),'A new session replaces the supplied previous session.');
post('/api/logout','both','Revoke the current local session',{},envelope({ok:fixture}),'A revoked session cannot be reused.');
get('/api/evidence-requests','both','Read own-tenant structured fixture evidence requests',ref('EvidenceRequests'));
post('/api/evidence-requests/create','admin','Request confirmation of a dataset referenced in a current candidate',{issue_id:issue,expected_version:id,dataset:str,kind:en('confirm_record','explain_discrepancy')},ref('EvidenceRequest'),'Reject duplicate active requests and stale candidate versions.');
post('/api/evidence-requests/respond','customer','Respond to sample evidence request',{id:{type:'string',format:'uuid'},expected_version:id,response:en('matches_sample','correction_needed','unavailable')},ref('EvidenceRequest'),'Stale or closed requests cannot be answered.');
post('/api/evidence-requests/close','admin','Close responded request without editing finding',{id:{type:'string',format:'uuid'},expected_version:id},ref('EvidenceRequest'),'Requires current replied request.');
post('/api/evidence-requests/cancel','admin','Cancel active request without changing report',{id:{type:'string',format:'uuid'},expected_version:id},ref('EvidenceRequest'),'Version checked; can cancel stale request.');
get('/api/operations','both','Read sanitized own-tenant operations activity and admin-only job health',ref('Operations'));
get('/api/onboarding','both','Read own-tenant sample onboarding and exact source requirements',ref('Onboarding'));
post('/api/onboarding/propose','admin','Propose seven-day bundled CSV scope',{expected_version:ver},ref('Onboarding'),'Optimistic version; stale requests are rejected.');
post('/api/onboarding/authorize','customer','Confirm exact sample consent',{expected_version:ver,scope_sha256:digest,confirm:fixture},ref('Onboarding'),'Exact scope/version; no real consent.');
post('/api/onboarding/accept','admin','Accept exact customer-authorized sample scope',{expected_version:ver,scope_sha256:digest,confirm:fixture},ref('Onboarding'),'Exact scope/version; expired and stale requests rejected.');
post('/api/onboarding/intake','admin','Stage and verify only accepted bundled CSVs',{expected_version:ver,scope_sha256:digest},ref('Onboarding'),'Atomic fixture staging and receipt; existing staged sources are reused.');
post('/api/onboarding/revoke','customer','Revoke the controlled sample scope',{expected_version:ver,scope_sha256:digest},ref('Onboarding'),'Optimistic version; no real customer authorization.');
get('/api/dashboard','both','Read own-tenant ten-layer dashboard',ref('Dashboard'));
get('/api/publications','both','List own-tenant report publications',envelope({publications:arr(envelope({id,as_of:date,created_ms:epoch,candidate_count:num,current:bool}))}));
get('/api/publication','both','Read a historic immutable publication',envelope({id,as_of:date,current:bool,reports:arr(domain)}),{id:qId},'INVALID_PUBLICATION_ID');
get('/api/ocr/queue','both','Read redacted document queue',envelope({fixture_only:fixture,documents:arr(ref('OCRSummary'))}));
get('/api/exceptions','both','Read exception tasks; admin also sees reviewer queues and drafts',envelope({fixture_only:fixture,tasks:arr(domain)},{reviewers:domain,notifications:arr(domain)}));
get('/api/review-exports','both','List approved customer review exports',envelope({fixture_only:fixture,exports:arr(ref('ExportMetadata'))}));
get('/api/review-exports/item','both','Read approved export and snapshot',ref('ExportItem'),{id:qId},'INVALID_EXPORT_QUERY');
get('/api/review-exports/download','both','Download an approved export artifact',domain,{id:qId,format:en('html','json','zip')},'INVALID_EXPORT_QUERY',{'text/html':{type:'string'},'application/json':domain,'application/zip':{type:'string',format:'binary'}});
post('/api/review-exports/ack','customer','Acknowledge receipt only, not report approval',{export_id:id,snapshot_sha256:digest},envelope({id,acknowledged:fixture,duplicate:bool,notice:str}),'Same customer and snapshot replay is acknowledged once; stale digest is rejected.');
get('/api/jobs','admin','List jobs and local schedule',envelope({fixture_only:fixture,server_ms:epoch,schedule:domain,jobs:arr(ref('Job')),pending:num,automatic_worker:bool}));
get('/api/jobs/history','admin','Read own-tenant job event history',envelope({id,events:arr(domain)}),{id:qId},'INVALID_JOB_QUERY');
post('/api/jobs/enqueue','admin','Queue a sample reconciliation',{request_id:{type:'string',format:'uuid',pattern:'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'},mode:jobMode,as_of:date,due_ms:epoch},ref('Job'),'Exact request_id replay returns duplicate=true; conflicting reuse returns 409.');
post('/api/jobs/schedule','admin','Configure local hourly or daily sample schedule',{expected_version:ver,enabled:bool,mode:jobMode,interval_minutes:en(60,1440),first_due_ms:epoch},domain,'Optimistic version check; stale version returns 409.');
post('/api/jobs/tick','admin','Process a bounded local scheduler tick',{},envelope({materialized_job_id:nullableId,processed:{anyOf:[domain,{type:'null'}]}}),'Occurrence and claim deduplication; not an external worker.');
post('/api/jobs/cancel','admin','Cancel a queued or retry-wait job',jobControl,ref('Job'),'Optimistic version check; stale version returns 409.');
post('/api/jobs/retry','admin','Advance an eligible retry-wait job',jobControl,ref('Job'),'Optimistic version check; stale version returns 409.');
get('/api/review-exports/preview','admin','Preview the current redacted sample report',envelope({fixture_only:fixture,ready:bool},{snapshot:domain,snapshot_sha256:digest,approval_sha256:digest,released_id:nullableId}));
post('/api/review-exports/release','admin','Approve a frozen customer-visible sample export',{publication_id:id,approval_sha256:digest},ref('ExportMetadata'),'Exact current approval replay is duplicate=true; stale publication or digest fails closed.');
get('/api/exceptions/history','admin','Read append-only task events',envelope({events:arr(domain)}),{issue_id:issue});
post('/api/exceptions/assign','admin','Assign a fictional reviewer',{issue_id:issue,expected_version:id,reviewer_id:en('procurement','operations','finance','customs','audit')},ref('TaskChange'),'Same current value is a duplicate; stale version returns 409.');
post('/api/exceptions/state','admin','Apply an allowed task transition',{issue_id:issue,expected_version:id,state:en('open','in_review','needs_evidence','reviewed')},ref('TaskChange'),'Same current value is a duplicate; stale version or disallowed transition returns 409.');
post('/api/exceptions/reminders','admin','Prepare deduplicated local reminder drafts',{},envelope({created:num,delivery_state:{const:'local_draft'}}),'Never sends messages; duplicate overdue drafts are suppressed.');
post('/api/exceptions/ack','admin','Acknowledge a local draft',{notification_id:id},envelope({acknowledged:fixture,duplicate:bool,delivery_state:{const:'local_draft'}}),'Same draft acknowledgement is idempotent.');
get('/api/ocr/history','admin','Read document version history',envelope({documents:arr(domain)}),{dataset});
post('/api/ocr/replace','admin','Generate the permitted synthetic amended scan',{dataset,digest,reason},ref('OCRDetail'),'Exact replacement replay is idempotent; only the permitted sample revision exists.');
get('/api/ocr/document','admin','Read own-tenant extraction and review detail',ref('OCRDetail'),{dataset,digest});
get('/api/ocr/image','admin','Read own-tenant generated scan image',domain,{dataset,digest},'UNEXPECTED_FIELDS',{'image/png':{type:'string',format:'binary'}});
post('/api/ocr/prepare','admin','Extract fields from a generated fixture scan',{dataset},ref('OCRDetail'),'Existing extraction is reused.');
post('/api/ocr/review','admin','Verify every OCR field explicitly against its image',{dataset,digest,decisions:{type:'array',minItems:1,items:reviewDecision}},ref('OCRDetail'),'Exact normalized final review replay is idempotent. Incomplete, stale or changed final review is rejected.',8192);
post('/api/ocr/return','admin','Request a legible sample replacement',{dataset,digest,reason},ref('OCRDetail'),'Same final return reason replays; conflicting review is rejected.');
post('/api/ocr/import','admin','Atomically import approved sample documents and reconcile',{as_of:date},shape({documents:num,source_mode:en('existing_import','ocr_first','supplemental_evidence','amended_evidence')},{duplicate:bool,batch_id:str,report_as_of:date,candidate_count:num,run_ids:arr(str),publication_id:id,prior_publication_id:nullableId},true),'Already imported sample returns duplicate=true.');
post('/api/stage','admin','Stage generated source fixtures only',{},envelope({sources:arr(domain)}),'Existing source fixtures are reused. No uploads accepted.');
post('/api/promote','admin','Promote validated staged fixtures',{},shape({sources:arr(domain)},{duplicate:bool},true),'Existing promotion returns duplicate=true.');
post('/api/reconcile','admin','Reconcile all ten layers and publish a sample report',{as_of:date},envelope({run_ids:arr(str),as_of:date,candidate_count:num,reused:bool}),'Same inputs and date reuse existing immutable runs.');
get('/api/evidence','admin','Inspect source lineage for a current finding',envelope({evidence:arr(domain)}),{run_id:str,issue_id:issue});
post('/api/review','admin','Append a candidate review annotation',{run_id:str,issue_id:issue,state:reviewState},envelope({review_state:reviewState,candidate_status:{const:'candidate_review'}},{duplicate:bool}),'Repeated current state returns duplicate=true; never changes underlying findings.');
export const PORTAL_ROUTES=Object.freeze(routes);
export function getPortalRoute(method:string|undefined,path:string){return PORTAL_ROUTES.find(r=>r.method===method&&r.path===path)}
// Only keys/duplicates here; handlers retain their resource validation and error codes.
export function validPortalQuery(route:Route,params:URLSearchParams){const keys=[...params.keys()];return keys.length===Object.keys(route.query).length&&Object.keys(route.query).every(k=>keys.filter(x=>x===k).length===1)}
const ocrSummary={dataset,status:en('waiting_to_extract','imported_sample','verified_sample','needs_replacement','awaiting_review'),field_count:num};
const exportFields={id,publication_id:id,as_of:date,created_ms:epoch,snapshot_sha256:digest,summary:domain,current:bool,acknowledged:bool};
const onboardingState=en('proposed','authorized','accepted','intake_verified','revoked');
const nullableDigest={anyOf:[digest,{type:'null'}]};
const requestState=en('requested','responded','closed','cancelled');
const schemas={
 EvidenceRequest:envelope({id:str,issue_id:issue,title:str,layer:str,dataset:str,kind:en('confirm_record','explain_discrepancy'),publication_id:id,version:id,state:requestState,current:bool,created_ms:epoch,history:arr(envelope({version:id,state:requestState,response:{anyOf:[en('matches_sample','correction_needed','unavailable'),{type:'null'}]},role:en('admin','customer'),created_ms:epoch}))}),
 EvidenceRequests:envelope({fixture_only:fixture,external_delivery:{const:false},mode:en('admin','customer'),requests:arr(ref('EvidenceRequest')),candidates:arr(envelope({issue_id:issue,version:id,title:str,layer:str,datasets:arr(str)}))}),
 Operations:envelope({fixture_only:fixture,mode:en('customer','admin'),live_monitoring:{const:false},onboarding:envelope({state:str,expected_sources:num,intake_verified:bool}),publication:envelope({count:num,latest_as_of:{anyOf:[date,{type:'null'}]}}),approved_reports:num,activity:arr(envelope({category:str,occurred_at:{type:'string',format:'date-time'},outcome:en('allowed','denied'),role:en('admin','customer','system')}))},{health:envelope({reconciliation_jobs:envelope({queued:num,running:num,retry_wait:num,succeeded:num,failed:num,cancelled:num}),ingestion_jobs:envelope({queued:num,running:num,succeeded:num,rejected:num,dead:num}),expired_job_leases:num,expired_ingestion_leases:num,due_reconciliation:num,automatic_worker:bool,schedule_enabled:bool,requires_attention:bool,backup_status:{const:'not_inferred_from_dashboard'}})}),
 Onboarding:envelope({fixture_only:fixture,live_admission:{const:false},mode:en('customer','admin'),state:en('not_started','proposed','authorized','accepted','intake_verified','revoked','expired'),version:ver,scope_sha256:nullableDigest,expires_ms:nullableId,fixture_as_of:date,scope:{const:'read_only_fixture_reconciliation'},source_mode:{const:'bundled_csv_only'},source_requirements:arr(envelope({dataset:str,filename:str,row_count:num,sha256:digest,format:{const:'normalized_fixture_csv'},purpose:str,fields:arr(str)})),source_count:num,expected_rows:num,intake_ready:bool,intake_blocked_by_ocr:bool,intake_verified:bool,history:arr(envelope({version:id,state:onboardingState,role:en('admin','customer'),created_ms:epoch,expires_ms:epoch,scope_sha256:digest,intake_sha256:nullableDigest}))}),
 Error:envelope({error:str}),
 Dashboard:envelope({mode:en('customer','admin'),tenant_name:str,fixture:en('exception','clean'),fixture_only:fixture,as_of:date,reports:arr(domain),reviews:arr(domain),progress:envelope({expected:num,staged:num,promoted:num,reported:bool}),layers:arr({type:'array',items:str,minItems:2,maxItems:2})},{sources:arr(domain)}),
 OCRSummary:envelope(ocrSummary,{document_version:id}),
 OCRDetail:envelope({...ocrSummary,receipt:domain,review_digest:digest,document_version:id},{parent_digest:digest,replacement_reason:str,approval:domain,approval_digest:digest,correction_count:num,actor:str,return_reason:str,imported:domain,duplicate:bool}),
 ExportMetadata:envelope(exportFields,{duplicate:bool}),
 ExportItem:envelope({...exportFields,snapshot:domain}),
 TaskChange:envelope({version:id},{state:str,duplicate:bool}),
 Job:envelope({id,mode:jobMode,as_of:date,due_ms:epoch,source_sha256:digest,schedule_version:nullableId,skipped_slots:num,created_ms:epoch,version:id,state:str,attempt:num,max_attempts:num,available_ms:nullableId,lease_until_ms:nullableId,error_code:{type:['string','null']},candidate_count:nullableId,publication_id:nullableId},{duplicate:bool})
};
export function openApiDocument(){
 const paths:Record<string,Record<string,unknown>>={};
 for(const r of PORTAL_ROUTES){
  const error=(description:string,code?:string)=>({description,content:{'application/json':{schema:ref('Error'),...(code?{example:{error:code}}:{})}}});
  const responses:Record<string,unknown>={'200':{description:'Successful local fixture response',content:r.media?Object.fromEntries(Object.entries(r.media).map(([k,v])=>[k,{schema:v}])):{'application/json':{schema:r.success}},...(r.path==='/api/review-exports/download'?{headers:{'Content-Disposition':{schema:str,description:'Attachment filename'}}}:{}),...(r.path==='/api/session'||r.path==='/api/logout'?{headers:{'Set-Cookie':{schema:str,description:'HttpOnly SameSite=Strict fixture session cookie or revocation'}}}:{})},
    '400':error('Invalid path, query, JSON, body fields or domain values',r.queryError),
    '403':error('Loopback, origin or scope rejected',r.access==='admin'?'ADMIN_FIXTURE_REQUIRED':r.access==='customer'?'CUSTOMER_FIXTURE_REQUIRED':'LOOPBACK_ONLY'),
    '500':error('Unexpected failure; no internal details returned','LOCAL_PORTAL_ERROR')};
  if(r.access!=='public'){responses['401']=error('Fixture session missing or expired','SIGN_IN_TO_FIXTURE');responses['404']=error('Resource absent or outside tenant scope','NOT_FOUND');responses['429']=error('Local session or action rate limit','LOCAL_RATE_LIMIT')}
  if(r.body){responses['413']=error('Request exceeds byte limit or applicable fixture limit','BODY_LIMIT');responses['415']=error('Content-Type must be exactly application/json','JSON_REQUIRED');responses['429']=error('Local login, session or action rate limit','LOCAL_RATE_LIMIT');if(r.access!=='public'&&r.path!=='/api/logout'){responses['409']=error('Conflict or unmet workflow prerequisite',r.path.startsWith('/api/jobs/')?'JOB_REQUEST_CONFLICT':undefined);responses['422']=error('Fixture validation or source integrity failed',undefined)}}
  if(r.path==='/api/evidence')responses['422']=error('Source evidence unavailable','EVIDENCE_UNAVAILABLE');
  (paths[r.path]??={})[r.method.toLowerCase()]={operationId:r.method.toLowerCase()+r.path.split('/').slice(2).map(s=>s.replace(/[^a-z0-9]/g,'_')).map(s=>s[0].toUpperCase()+s.slice(1)).join(''),summary:r.summary,tags:[r.path.split('/')[2]],'x-access':r.access,security:r.access==='public'?[]:[{fixtureCookie:[]}],parameters:[...Object.entries(r.query).map(([name,schema])=>({name,in:'query',required:true,schema})),...(r.body?[{name:'Origin',in:'header',required:true,schema:str,description:'Exact origin of the current 127.0.0.1 portal.'}]:[])],...(r.body?{requestBody:{required:true,content:{'application/json':{schema:r.body}}},'x-max-request-bytes':r.maxBytes}:{}),...(r.replay?{'x-replay':r.replay}:{}),responses};
 }
 return {openapi:'3.1.0',info:{title:'ImportClose Canada local fixture API',version:'0.23.3',description:'Synthetic loopback only. Cookie session selects tenant and role; never supply tenant IDs, credentials, sources or uploads. This is not a live integration contract. Request schemas describe exact keys; service-specific validation and workflow rules also apply. Extensive domain records may be open-ended. Error examples are representative, not an exhaustive enumeration.'},servers:[{url:'/',description:'Same loopback fixture origin'}],paths,components:{securitySchemes:{fixtureCookie:{type:'apiKey',in:'cookie',name:'ic_demo'}},schemas}};
}
