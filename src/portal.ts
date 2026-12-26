// Local, explicitly fictional portal. No external exposure, arbitrary uploads, or production credentials.
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {openFixtureDatabase,validateFixtureStorage} from './fixture-storage.ts';
import {SCHEMAS,LAYERS,validCell,type Dataset} from './contract.ts';
import {openLocal,loadFixtures,createLocalService} from './store.ts';
import {runForUpload} from './ingestion.ts';
import {transaction} from './transaction.ts';
import {OCR_DATASETS,makeFixtureScan} from './ocr-import.ts';
import type {MappingSpec,Selection} from './mapping.ts';
import {createOCRReviewQueue,OCRQueueError} from './ocr-review.ts';
import {syncExceptionPublication,exceptionQueue,changeException,exceptionHistory,draftReminders,acknowledgeDraft,ExceptionError} from './exceptions.ts';
import {reviewExportList,reviewExportPreview,releaseReviewExport,reviewExportItem,reviewExportDownload,acknowledgeReviewExport,ReviewExportError} from './review-exports.ts';
import {createReconciliationJobs,JobError,JobBlocked} from './reconciliation-jobs.ts';
import {createEvidenceRequests,EvidenceRequestError} from './evidence-requests.ts';
import {createPilotScope,PilotScopeError} from './pilot-scope.ts';
import {operationsView,OperationsError} from './operations.ts';
import {createOnboarding,OnboardingError} from './onboarding.ts';
import {getPortalRoute,validPortalQuery,openApiDocument} from './portal-contract.ts';
import type {Finding} from './rules/procurement.ts';
const DATASETS=Object.keys(SCHEMAS) as Dataset[];
const DEMO_DATE='2026-12-23';
const PERSONAS={
 'customer-a':{user:'ALICE',tenant:'TENANT-DEMO-A',name:'Northline Imports (fictional)',mode:'customer',fixture:'exception'},
 'customer-b':{user:'BOB',tenant:'TENANT-DEMO-B',name:'Maple Harbour Trading (fictional)',mode:'customer',fixture:'clean'},
 'admin-a':{user:'PORTAL_ADMIN_A',tenant:'TENANT-DEMO-A',name:'Northline Imports (fictional)',mode:'admin',fixture:'exception'},
 'admin-b':{user:'PORTAL_ADMIN_B',tenant:'TENANT-DEMO-B',name:'Maple Harbour Trading (fictional)',mode:'admin',fixture:'clean'}
} as const;
type Persona=typeof PERSONAS[keyof typeof PERSONAS];
type Session={persona:Persona,token:string,expires:number};
type BrowserSession=Session&{workspaceContext:string};
type Dict=Record<string,unknown>;
const obj=(x:unknown):Dict=>x&&typeof x==='object'&&!Array.isArray(x)?x as Dict:{};
const STATIC:Record<string,[string,string]>={
 '/':['index.html','text/html; charset=utf-8'],'/icons.js':['icons.js','text/javascript; charset=utf-8'],'/favicon.svg':['favicon.svg','image/svg+xml'],'/favicon.ico':['favicon.ico','image/x-icon'],'/favicon-32.png':['favicon-32.png','image/png'],'/apple-touch-icon.png':['apple-touch-icon.png','image/png'],'/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],'/sw.js':['sw.js','text/javascript; charset=utf-8'],'/pwa-register.js':['pwa-register.js','text/javascript; charset=utf-8'],'/pwa-icon-192.png':['pwa-icon-192.png','image/png'],'/pwa-icon-512.png':['pwa-icon-512.png','image/png'],'/pwa-icon-maskable.png':['pwa-icon-maskable.png','image/png'],'/pwa-touch.png':['pwa-touch.png','image/png'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/onboarding.js':['onboarding.js','text/javascript; charset=utf-8'],'/operations.js':['operations.js','text/javascript; charset=utf-8'],'/evidence-requests.js':['evidence-requests.js','text/javascript; charset=utf-8'],'/ocr-review.js':['ocr-review.js','text/javascript; charset=utf-8'],'/exceptions.js':['exceptions.js','text/javascript; charset=utf-8'],'/review-exports.js':['review-exports.js','text/javascript; charset=utf-8'],'/reconciliation-jobs.js':['reconciliation-jobs.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/made-in-canada.webp':['made-in-canada.webp','image/webp'],'/port-illustration.png':['port-illustration.png','image/png'],'/document-illustration.png':['document-illustration.png','image/png'],'/integration-illustration.png':['integration-illustration.png','image/png'],'/components.js':['components.js','text/javascript; charset=utf-8'],'/service-planner.js':['service-planner.js','text/javascript; charset=utf-8'],'/pilot-scope.js':['pilot-scope.js','text/javascript; charset=utf-8'],'/knowledge-bank.js':['knowledge-bank.js','text/javascript; charset=utf-8'],'/cad-field-map-overview.svg':['cad-field-map-overview.svg','image/svg+xml'],'/cad-field-map-lines.svg':['cad-field-map-lines.svg','image/svg+xml']
};
class PortalError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
function requireReply(r:{status:number,body:unknown},allowed:number[]){if(!allowed.includes(r.status))throw new PortalError(r.status,String(obj(r.body).error??'FIXTURE_TASK_FAILED'));return obj(r.body)}
const secureHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
function send(res:ServerResponse,status:number,data:unknown,headers:Record<string,string>={}){res.writeHead(status,{...secureHeaders,'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(data))}
async function body(req:IncomingMessage,max=2048):Promise<Dict>{
 if(req.headers['content-type']!=='application/json')throw new PortalError(415,'JSON_REQUIRED');
 const length=req.headers['content-length'];if(length!==undefined&&(!/^\d+$/.test(length)||Number(length)>max))throw new PortalError(413,'BODY_LIMIT');
 const bytes=await new Promise<Buffer>((resolve,reject)=>{
  let size=0;const chunks:Buffer[]=[];
  req.on('data',(c:Buffer)=>{const b=Buffer.from(c);size+=b.length;if(size>max){req.pause();reject(new PortalError(413,'BODY_LIMIT'));return;}chunks.push(b)});
  req.once('end',()=>resolve(Buffer.concat(chunks)));req.once('aborted',()=>reject(new PortalError(400,'REQUEST_ABORTED')));req.once('error',()=>reject(new PortalError(400,'REQUEST_ERROR')));
 });
 try{const j=JSON.parse(bytes.toString('utf8'));if(!j||typeof j!=='object'||Array.isArray(j))throw Error();return j}catch{throw new PortalError(400,'INVALID_JSON')}
}
const exact=(o:Dict,keys:string[])=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function createPortal(preload=true,storageDir?:string,options:{controlled?:boolean,scheduler?:boolean,jobClock?:()=>number,onboardingClock?:()=>number,pollMs?:number}={}){
 if(process.env.NODE_ENV==='production')throw Error('Synthetic portal cannot start in production mode');
 const controlled=options.controlled===true;
 if(controlled&&(preload||!storageDir||options.scheduler))throw Error('Controlled mode requires empty persistent fixture storage and no scheduler');
 if(options.scheduler&&!storageDir)throw Error('Local scheduler requires persistent fixture storage');
 if(options.pollMs!==undefined&&(!Number.isInteger(options.pollMs)||options.pollMs<50||options.pollMs>60000))throw Error('Invalid fixture poll interval');
 const db=storageDir?openFixtureDatabase(storageDir):openLocal(),service=createLocalService(db);
 const initialized=!!db.prepare('SELECT 1 FROM tenants LIMIT 1').get(),storedControlled=!!db.prepare('SELECT 1 FROM controlled_portal_mode').get();
 if(initialized&&storedControlled!==controlled){db.close();throw Error('Controlled fixture mode mismatch; use a separate fresh store')}
 if(!initialized){
  loadFixtures(db,false);
  db.exec('BEGIN IMMEDIATE');try{
   for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']]){db.prepare('INSERT INTO users(id,enabled) VALUES(?,1)').run(p.user);db.prepare("INSERT INTO memberships(tenant_id,user_id,role,enabled) VALUES(?,?,'customer_admin',1)").run(p.tenant,p.user)}
   db.exec('INSERT INTO portal_fixture_instance VALUES(1,1)');if(controlled)db.exec('INSERT INTO controlled_portal_mode VALUES(1,1)');db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');db.close();throw e;}
 }
 const evidenceRequests=createEvidenceRequests(db);
 const pilotScope=createPilotScope(db);
 const onboarding=createOnboarding(db,options.onboardingClock);
 const currentIntake=(s:Session)=>{if(controlled)onboarding.assertCurrentIntake(s.persona.tenant,s.persona.user)};
 const canProcess=(s:Session)=>{try{return onboarding.assertCurrentIntake(s.persona.tenant,s.persona.user)}catch{return false}};
 // Keep the current permission/receipt read and all writes in one SQLite writer
 // transaction; another opener cannot revoke or change evidence between them.
 const withControlledScope=<T>(s:Session,fn:()=>T):T=>controlled?transaction(db,()=>{currentIntake(s);return fn()}):fn();
 const ocr=createOCRReviewQueue(makeFixtureScan,db);
 const sessions=new Map<string,BrowserSession>(),limits=new Map<string,{start:number,count:number}>();
 const throttle=(key:string,max:number)=>{
  const now=Date.now();let w=limits.get(key);if(!w||now-w.start>=60000){w={start:now,count:0};limits.set(key,w);}
  if(++w.count>max)throw new PortalError(429,'LOCAL_RATE_LIMIT');
 };
 const publication=(tenant:string)=>{
  const r=db.prepare('SELECT id,as_of,procurement_id,operations_id,customs_finance_id,cost_audit_id FROM portal_publications WHERE tenant_id=? ORDER BY id DESC LIMIT 1').get(tenant);
  return r?{id:Number(r.id),as_of:String(r.as_of),ids:[r.procurement_id,r.operations_id,r.customs_finance_id,r.cost_audit_id].map(String)}:undefined;
 };
 const currentSession=(req:IncomingMessage)=>{
  const values=(req.headers.cookie??'').split(';').map(c=>c.trim()).filter(c=>c.startsWith('ic_demo='));
  const raw=values.length===1?values[0].slice(8):'';if(!/^[a-f0-9]{64}$/.test(raw))return null;
  const s=sessions.get(raw);if(!s||s.expires<=Date.now()){if(s){service.revoke(s.token);sessions.delete(raw);limits.delete(raw);limits.delete(raw+':action')}return null;}
  const member=db.prepare('SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role=?').get(s.persona.user,s.persona.tenant,'customer_admin');if(!member){service.revoke(s.token);sessions.delete(raw);limits.delete(raw);limits.delete(raw+':action');return null}return {key:raw,...s};
 };
 const rows=(tenant:string)=>db.prepare(`SELECT u.id,u.dataset,u.status,u.row_count,u.sha256,j.state AS job_state,m.mapping_version,m.batch_id FROM source_uploads u JOIN ingestion_jobs j ON j.tenant_id=u.tenant_id AND j.upload_id=u.id LEFT JOIN promotion_uploads m ON m.tenant_id=u.tenant_id AND m.upload_id=u.id WHERE u.tenant_id=? AND u.id=(SELECT x.id FROM source_uploads x LEFT JOIN ocr_import_links l ON l.tenant_id=x.tenant_id AND l.upload_id=x.id LEFT JOIN ocr_documents d ON d.tenant_id=l.tenant_id AND d.dataset=l.dataset AND d.review_digest=l.review_digest WHERE x.tenant_id=u.tenant_id AND x.dataset=u.dataset AND (x.filename=x.dataset||'.csv' OR l.upload_id IS NOT NULL) ORDER BY CASE WHEN d.document_version=2 THEN 0 WHEN x.filename=x.dataset||'.csv' THEN 1 ELSE 2 END,x.id LIMIT 1) ORDER BY u.dataset`).all(tenant);

 function stage(s:Session){
  const {persona:p,token}=s,dir=new URL('../fixtures/'+p.fixture+'/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
  for(const dataset of DATASETS){
   if(db.prepare('SELECT 1 FROM ocr_import_links WHERE tenant_id=? AND dataset=?').get(p.tenant,dataset))continue;
   const filename=dataset+'.csv',bytes=readFileSync(new URL(filename,dir)),expected=manifest.files.find((f:Dict)=>f.dataset===dataset);
   if(!expected||expected.sha256!==createHash('sha256').update(bytes).digest('hex'))throw new PortalError(422,'FIXTURE_HASH_MISMATCH');
   const up=requireReply(service.upload(token,p.tenant,{dataset,filename,mime:'text/csv',fixture_only:true,bytes}),[200,202]);
   if(up.duplicate!==true&&runForUpload(db,p.tenant,String(up.upload_id))!=='succeeded')throw new PortalError(422,'FIXTURE_STAGING_FAILED');
  }
  return {sources:rows(p.tenant)};
 }
 function promote(s:Session){
  currentIntake(s);
  const {persona:p,token}=s,sourceRows=rows(p.tenant);
  if(sourceRows.length!==DATASETS.length||sourceRows.some(r=>r.job_state!=='succeeded'))throw new PortalError(409,'STAGE_ALL_SAMPLE_FILES_FIRST');
  if(sourceRows.every(r=>r.batch_id))return {duplicate:true,sources:sourceRows};
  if(sourceRows.some(r=>r.batch_id))throw new PortalError(409,'PARTIAL_PROMOTION_REQUIRES_REVIEW');
  const items:Selection[]=[];
  for(const r of sourceRows){
   const dataset=String(r.dataset) as Dataset,headers=Object.keys(SCHEMAS[dataset]),mapping_id='PORTAL-'+dataset;
   const old=db.prepare('SELECT version FROM mapping_versions WHERE tenant_id=? AND mapping_id=? ORDER BY version DESC LIMIT 1').get(p.tenant,mapping_id);
   const spec:MappingSpec={mapping_id,expected_version:Number(old?.version??0),dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};
   const approved=requireReply(service.approveMapping(token,p.tenant,spec),[201]);
   const version=Number(approved.version),upload_id=String(r.id),preview=requireReply(service.previewUpload(token,p.tenant,upload_id,mapping_id,version),[200]);
   items.push({upload_id,mapping_id,version,preview_hash:String(preview.preview_hash)});
  }
  const result=requireReply(service.promoteBatch(token,p.tenant,items),[200,201]);
  return {...result,sources:rows(p.tenant)};
 }
 function reconcile(s:Session,asOf:string){
  currentIntake(s);
  if(!validCell('date',asOf))throw new PortalError(400,'INVALID_AS_OF');
  const {persona:p,token}=s,sourceRows=rows(p.tenant);
  if(sourceRows.length!==DATASETS.length||sourceRows.some(r=>!r.batch_id))throw new PortalError(409,'PROMOTE_SAMPLE_FILES_FIRST');
  const reports=[service.runProcurement,service.runOperations,service.runCustomsFinance,service.runCostAudit].map(fn=>requireReply(fn(token,p.tenant,asOf),[200,201]));
  const rollup=obj(reports[3].outputs),actual=reports.reduce((n,r)=>n+Number(r.finding_count),0);
  const priorIds=reports.slice(0,3).flatMap(r=>(r.findings as Finding[]).map(f=>f.issue_id)).sort();
  if(actual!==rollup.overall_candidate_count||JSON.stringify(priorIds)!==JSON.stringify(rollup.prior_candidate_ids))throw new PortalError(409,'INCONSISTENT_REPORT_SET');
  const ids=reports.map(r=>String(r.run_id)),old=publication(p.tenant);
  if(!old||old.as_of!==asOf||old.ids.some((x,i)=>x!==ids[i])){
   transaction(db,()=>{
    db.prepare('INSERT INTO portal_publications(tenant_id,as_of,procurement_id,operations_id,customs_finance_id,cost_audit_id,published_by,created_ms) VALUES(?,?,?,?,?,?,?,?)').run(p.tenant,asOf,...ids,p.user,Date.now());
    syncExceptionPublication(db,p.tenant,p.user);
    db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(p.tenant,p.user,'fixture_report_published',ids[3],'allowed');
   });
  }
  return {run_ids:reports.map(r=>r.run_id),as_of:asOf,candidate_count:actual,reused:reports.every(r=>r.duplicate===true)};
 }
 // All source staging, mapping, promotion, OCR lineage and report publication share a transaction.
 // On a fresh tenant, OCR is the sole source for these three datasets; a preloaded tenant
 // links them as additional evidence without pretending identical values are new revisions.
 function importReviewed(s:Session,asOf:string){
  if(!validCell('date',asOf))throw new PortalError(400,'INVALID_AS_OF');
  const {persona:p,token}=s;
  return transaction(db,()=>{
   const approved=ocr.approvedSet(p.tenant,p.user),pending=approved.filter(e=>!e.imported),prior=publication(p.tenant);
   if(!pending.length){
    const latest=db.prepare('SELECT batch_id FROM ocr_import_publications WHERE tenant_id=? ORDER BY publication_id DESC,created_ms DESC,rowid DESC LIMIT 1').get(p.tenant);
    const last=latest?.batch_id??approved[0].imported!.batch_id;
    return {duplicate:true,batch_id:last,documents:3,report_as_of:prior?.as_of,source_mode:'existing_import'};
   }
   const baseline=rows(p.tenant),fresh=baseline.length===0;
   if(!fresh&&(baseline.length!==DATASETS.length||baseline.some(r=>!r.batch_id)))throw new PortalError(409,'FINISH_EXISTING_SAMPLE_WORKFLOW_FIRST');
   const links=db.prepare('SELECT dataset FROM ocr_import_links WHERE tenant_id=?').all(p.tenant);
   if(links.length&&new Set(links.map(l=>l.dataset)).size!==3)throw new PortalError(409,'OCR_INCOMPLETE_IMPORT');
   if(links.length&&pending.some(e=>e.version!==2))throw new PortalError(409,'OCR_INCOMPLETE_IMPORT');
   const files:{dataset:Dataset,bytes:Buffer,mapping:MappingSpec}[]=pending.map(e=>({dataset:e.dataset,bytes:e.approval.derived,mapping:e.approval.approval.mapping}));
   if(fresh){
    const dir=new URL('../fixtures/'+p.fixture+'/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
    for(const dataset of DATASETS.filter(d=>!(OCR_DATASETS as readonly string[]).includes(d))){
     const bytes=readFileSync(new URL(dataset+'.csv',dir)),expected=manifest.files.find(f=>f.dataset===dataset),headers=Object.keys(SCHEMAS[dataset]);
     if(!expected||expected.sha256!==createHash('sha256').update(bytes).digest('hex'))throw new PortalError(422,'FIXTURE_HASH_MISMATCH');
     files.push({dataset,bytes,mapping:{mapping_id:'PORTAL-'+dataset,expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(h=>[h,{header:h,transform:'strict'}])),ignored_headers:[]}});
    }
   }
   const items:Selection[]=[];const uploads=new Map<string,string>();
   for(const f of files){
    const scan=pending.find(e=>e.dataset===f.dataset),filename=f.dataset+(scan?'-reviewed-scan-v'+scan.version:'')+'.csv';
    const up=requireReply(service.upload(token,p.tenant,{dataset:f.dataset,filename,mime:'text/csv',fixture_only:true,bytes:f.bytes}),[202]);
    const upload_id=String(up.upload_id);
    if(runForUpload(db,p.tenant,upload_id)!=='succeeded')throw new PortalError(422,'OCR_STAGING_FAILED');
    const staged=requireReply(service.getUpload(token,p.tenant,upload_id),[200]);
    if(staged.sha256!==createHash('sha256').update(f.bytes).digest('hex'))throw new PortalError(422,'OCR_STAGE_LINEAGE');
    const old=db.prepare('SELECT max(version) AS version FROM mapping_versions WHERE tenant_id=? AND mapping_id=?').get(p.tenant,f.mapping.mapping_id);
    const m=requireReply(service.approveMapping(token,p.tenant,{...f.mapping,expected_version:Number(old?.version??0)}),[201]),version=Number(m.version);
    const preview=requireReply(service.previewUpload(token,p.tenant,upload_id,f.mapping.mapping_id,version),[200]);
    if(preview.error_count!==0||scan&&preview.valid_rows!==1)throw new PortalError(422,'OCR_MAPPING_FAILED');
    items.push({upload_id,mapping_id:f.mapping.mapping_id,version,preview_hash:String(preview.preview_hash)});uploads.set(f.dataset,upload_id);
   }
   const promotion=requireReply(service.promoteBatch(token,p.tenant,items),[201]),batch=String(promotion.batch_id);
   for(const e of pending){
    const upload=uploads.get(e.dataset)!;
    const pr=db.prepare('SELECT disposition,revision FROM promotion_rows WHERE tenant_id=? AND upload_id=?').all(p.tenant,upload);
    const disposition=fresh?'inserted':e.version===1?'unchanged':e.dataset==='customs'?'inserted':'revised';
    if(pr.length!==1||pr[0].disposition!==disposition||pr[0].revision!==(disposition==='revised'?2:1))throw new PortalError(422,'OCR_UNEXPECTED_REVISION_DISPOSITION');
    db.prepare('INSERT INTO ocr_import_links VALUES(?,?,?,?,?,?,?,?)').run(p.tenant,e.dataset,e.review_digest,e.approval.approval_digest,upload,batch,p.user,Date.now());
    db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(p.tenant,p.user,'fixture_ocr_imported',e.approval.approval_digest);
   }
   const report=reconcile(s,asOf),published=publication(p.tenant);
   if(!published)throw new PortalError(422,'OCR_PUBLICATION_MISSING');
   db.prepare('INSERT INTO ocr_import_publications VALUES(?,?,?,?,?,?)').run(p.tenant,batch,prior?.id??null,published.id,p.user,Date.now());
   return {...promotion,documents:pending.length,source_mode:fresh?'ocr_first':pending.some(e=>e.version===2)?'amended_evidence':'supplemental_evidence',report_as_of:report.as_of,candidate_count:report.candidate_count,run_ids:report.run_ids,publication_id:published.id,prior_publication_id:prior?.id??null};

  });
 }
 const jobs=createReconciliationJobs(db,(tenant,user,asOf)=>{
  const p=[PERSONAS['admin-a'],PERSONAS['admin-b']].find(p=>p.tenant===tenant&&p.user===user);
  if(!p)throw new JobBlocked('AUTHORIZATION_REVOKED');
  let token:string;try{token=service.issueFixtureSession(user)}catch{throw new JobBlocked('AUTHORIZATION_REVOKED')}
  try{
   const r=reconcile({persona:p,token,expires:Date.now()+3600000},asOf);
   return {candidate_count:r.candidate_count,publication_id:publication(tenant)?.id??null};
  }catch(e){if(e instanceof PortalError&&e.message==='PROMOTE_SAMPLE_FILES_FIRST')throw new JobBlocked('SOURCE_NOT_READY');if(controlled&&e instanceof OnboardingError)throw new JobBlocked('AUTHORIZATION_REVOKED');throw e}
  finally{service.revoke(token)}
 },options.jobClock??Date.now,controlled?(tenant,user)=>{const scope=onboarding.currentIntakeBinding(tenant,user),sources=rows(tenant);if(sources.length!==DATASETS.length||sources.some(r=>!r.batch_id))throw new JobBlocked('SOURCE_NOT_READY');return scope}:undefined);
 if(preload)for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']]){
  const token=service.issueFixtureSession(p.user),s={persona:p,token,expires:Date.now()+3600000};try{if(!publication(p.tenant)){stage(s);promote(s);reconcile(s,DEMO_DATE)}}finally{service.revoke(token)}
 }
 // Backfill only the latest pre-W20 publication; historical reports remain immutable.
 for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']])if(publication(p.tenant))syncExceptionPublication(db,p.tenant,p.user);
 function dashboard(s:Session){
  const {persona:p,token}=s,pub=publication(p.tenant),sources=rows(p.tenant),reports=pub?pub.ids.map(id=>requireReply(service.getReconciliationRun(token,p.tenant,id),[200])):[];
  const reviewRows=pub?db.prepare('SELECT r.run_id,r.issue_id,r.state,r.created_ms FROM finding_reviews r WHERE r.tenant_id=? AND r.id=(SELECT max(x.id) FROM finding_reviews x WHERE x.tenant_id=r.tenant_id AND x.run_id=r.run_id AND x.issue_id=r.issue_id) ORDER BY r.id').all(p.tenant).filter(r=>pub.ids.includes(String(r.run_id))):[];
  return {mode:p.mode,tenant_name:p.name,fixture:p.fixture,fixture_only:true,as_of:pub?.as_of??DEMO_DATE,reports,reviews:reviewRows,progress:{expected:DATASETS.length,staged:sources.filter(r=>r.job_state==='succeeded').length,promoted:sources.filter(r=>r.batch_id).length,reported:reports.length===4},layers:LAYERS,...(controlled?{controlled_intake_required:true,controlled_intake_ready:canProcess(s)}:{}),...(p.mode==='admin'?{sources}: {})};
 }
 function finding(s:Session,runId:string,issueId:string,history=false){
  const pub=publication(s.persona.tenant);if(!pub?.ids.includes(runId)&&!(history&&db.prepare('SELECT 1 FROM portal_publications WHERE tenant_id=? AND (procurement_id=? OR operations_id=? OR customs_finance_id=? OR cost_audit_id=?)').get(s.persona.tenant,runId,runId,runId,runId)))throw new PortalError(404,'NOT_FOUND');
  const row=db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? AND issue_id=?').get(s.persona.tenant,runId,issueId);if(!row)throw new PortalError(404,'NOT_FOUND');return JSON.parse(String(row.finding_json)) as Finding;
 }
 if(storageDir)validateFixtureStorage(db,false);
 const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
  try{
   const host=req.headers.host??'';const address=server.address();if(req.socket.remoteAddress!=='127.0.0.1'||!address||typeof address==='string'||host!=='127.0.0.1:'+address.port)throw new PortalError(403,'LOOPBACK_ONLY');
   if((req.url??'').length>2048||!req.url?.startsWith('/')||req.url.startsWith('//'))throw new PortalError(400,'INVALID_PATH');
   const url=new URL(req.url, 'http://'+host),path=url.pathname,method=req.method;
   req.setTimeout(5000,()=>req.destroy());
   if(method==='GET'&&Object.hasOwn(STATIC,path)){const [file,type]=STATIC[path];res.writeHead(200,{...secureHeaders,'Content-Type':type});res.end(readFileSync(new URL('../portal/'+file,import.meta.url)));return;}
   if(method==='POST'&&req.headers.origin!=='http://'+host)throw new PortalError(403,'ORIGIN_REQUIRED');
   const route=getPortalRoute(method,path);
   const checkQuery=()=>{if(route&&!validPortalQuery(route,url.searchParams))throw new PortalError(400,route.queryError)};
   if(method==='GET'&&path==='/api/openapi.json'){checkQuery();send(res,200,openApiDocument());return;}
   if(method==='POST'&&path==='/api/session'){
    checkQuery();
    throttle('login',30);
    const b=await body(req);if(!exact(b,['persona'])||typeof b.persona!=='string'||!Object.hasOwn(PERSONAS,b.persona))throw new PortalError(400,'UNKNOWN_FIXTURE_PERSONA');
    const old=currentSession(req);if(old){sessions.delete(old.key);service.revoke(old.token);limits.delete(old.key);limits.delete(old.key+':action')}
    for(const [k,s] of sessions)if(s.expires<=Date.now()){sessions.delete(k);service.revoke(s.token);limits.delete(k);limits.delete(k+':action')}
    if(sessions.size>=32)throw new PortalError(429,'LOCAL_SESSION_LIMIT');
    const p=PERSONAS[b.persona as keyof typeof PERSONAS],token=service.issueFixtureSession(p.user),key=randomBytes(32).toString('hex'),workspaceContext=randomBytes(24).toString('hex');sessions.set(key,{persona:p,token,expires:Date.now()+3600000,workspaceContext});
    send(res,200,{mode:p.mode,tenant_name:p.name},{'Set-Cookie':'ic_demo='+key+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600','X-ImportClose-Workspace':workspaceContext});return;
   }
   const s=currentSession(req);if(!s)throw new PortalError(401,'SIGN_IN_TO_FIXTURE');
   throttle(s.key,120);
   if(!route)throw new PortalError(404,'NOT_FOUND');
   // Browser tabs share a cookie. A tab may still show an older tenant, so bind its app requests
   // to the non-authoritative workspace context returned by its own login, before role or effects.
   // Direct fixture HTTP clients retain cookie-only compatibility; a context is never authorization.
   const context=req.headers['x-importclose-workspace'];
   if(context!==undefined&&(typeof context!=='string'||context!==s.workspaceContext))throw new PortalError(401,'WORKSPACE_CONTEXT_CHANGED');
   const resourceContext=url.searchParams.getAll('workspace_context');
   if(resourceContext.length&&method==='GET'&&['/api/ocr/image','/api/review-exports/download'].includes(path)){
    if(resourceContext.length!==1||resourceContext[0]!==s.workspaceContext)throw new PortalError(401,'WORKSPACE_CONTEXT_CHANGED');
    url.searchParams.delete('workspace_context');
   }
   if(route.access==='admin'&&s.persona.mode!=='admin')throw new PortalError(403,'ADMIN_FIXTURE_REQUIRED');
   if(route.access==='customer'&&s.persona.mode!=='customer')throw new PortalError(403,'CUSTOMER_FIXTURE_REQUIRED');
   checkQuery();
   const active=()=>{if(currentSession(req)?.key!==s.key)throw new PortalError(401,'SIGN_IN_TO_FIXTURE')};
   if(method==='GET'&&path==='/api/evidence-requests'){send(res,200,evidenceRequests.view(s.persona.tenant,s.persona.user));return;}
   if(method==='POST'&&['/api/evidence-requests/create','/api/evidence-requests/respond','/api/evidence-requests/close','/api/evidence-requests/cancel'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req);active();const t=s.persona.tenant,a=s.persona.user,action=path.split('/').at(-1);
    const fields=action==='create'?['issue_id','expected_version','dataset','kind']:['id','expected_version',...(action==='respond'?['response']:[])];
    if(!exact(b,fields))throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,action==='create'?evidenceRequests.create(t,a,b):evidenceRequests.change(t,a,action as 'respond'|'close'|'cancel',b));return;
   }
   if(method==='GET'&&path==='/api/operations'){const t=s.persona.tenant,a=s.persona.user;send(res,200,operationsView(db,t,a,s.persona.mode,onboarding.view(t,a),Date.now(),options.jobClock?.()??Date.now(),!!options.scheduler));return;}
   if(method==='GET'&&path==='/api/pilot-scope'){send(res,200,pilotScope.view(s.persona.tenant,s.persona.user));return;}
   if(method==='POST'&&['/api/pilot-scope/request','/api/pilot-scope/draft-quote','/api/pilot-scope/acknowledge','/api/pilot-scope/withdraw'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req);active();const action=path.split('/').at(-1)!.replace('-','_') as 'request'|'draft_quote'|'acknowledge'|'withdraw';
    send(res,200,pilotScope.change(s.persona.tenant,s.persona.user,action,b));return;
   }
   if(method==='GET'&&path==='/api/onboarding'){send(res,200,onboarding.view(s.persona.tenant,s.persona.user));return;}
   if(method==='POST'&&['/api/onboarding/propose','/api/onboarding/authorize','/api/onboarding/accept','/api/onboarding/intake','/api/onboarding/revoke'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req);active();
    const action=path.split('/').at(-1) as 'propose'|'authorize'|'accept'|'intake'|'revoke';
    const fields=action==='propose'?['expected_version']:['expected_version','scope_sha256',...(['authorize','accept'].includes(action)?['confirm']:[])];
    if(!exact(b,fields))throw new PortalError(400,'UNEXPECTED_FIELDS');
    const result=transaction(db,()=>{
     if(controlled&&(action==='accept'||action==='intake')){
      const tenant=s.persona.tenant,customer=tenant==='TENANT-DEMO-A'?'ALICE':'BOB';
      if(!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND m.user_id=? AND m.role='customer_admin' AND m.enabled=1 AND u.enabled=1").get(tenant,customer))throw new PortalError(409,'CONTROLLED_CUSTOMER_REVOKED');
     }
     const next=onboarding.change(s.persona.tenant,s.persona.user,action,b,()=>stage(s));
     if(controlled&&action==='intake')currentIntake(s);
     return next;
    });send(res,200,result);return;
   }
   if(method==='GET'&&path==='/api/dashboard'){send(res,200,dashboard(s));return;}
   if(method==='POST'&&path==='/api/logout'){const b=await body(req);active();if(!exact(b,[]))throw new PortalError(400,'UNEXPECTED_FIELDS');sessions.delete(s.key);service.revoke(s.token);limits.delete(s.key);limits.delete(s.key+':action');send(res,200,{ok:true},{'Set-Cookie':'ic_demo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});return;}
   if(method==='GET'&&path==='/api/publications'){
    const publications=db.prepare(`SELECT p.id,p.as_of,p.created_ms,(SELECT sum(finding_count) FROM reconciliation_runs r WHERE r.tenant_id=p.tenant_id AND r.id IN(p.procurement_id,p.operations_id,p.customs_finance_id,p.cost_audit_id)) AS candidate_count FROM portal_publications p WHERE p.tenant_id=? ORDER BY p.id DESC LIMIT 50`).all(s.persona.tenant);
    const result=publications.map((p,i)=>({...p,current:i===0}));
    send(res,200,{publications:result});return;
   }
   if(method==='GET'&&path==='/api/publication'){
    const id=url.searchParams.get('id');if([...url.searchParams.keys()].length!==1||!id||!/^\d{1,12}$/.test(id))throw new PortalError(400,'INVALID_PUBLICATION_ID');
    const p=db.prepare('SELECT * FROM portal_publications WHERE tenant_id=? AND id=?').get(s.persona.tenant,Number(id));if(!p)throw new PortalError(404,'NOT_FOUND');
    const reports=[p.procurement_id,p.operations_id,p.customs_finance_id,p.cost_audit_id].map(id=>requireReply(service.getReconciliationRun(s.token,s.persona.tenant,String(id)),[200]));
    send(res,200,{id:p.id,as_of:p.as_of,current:p.id===publication(s.persona.tenant)?.id,reports});return;
   }
   if(method==='GET'&&path==='/api/ocr/queue'){send(res,200,ocr.queue(s.persona.tenant));return;}
   if(method==='GET'&&path==='/api/exceptions'){send(res,200,exceptionQueue(db,s.persona.tenant,s.persona.mode==='admin'));return;}
   if(method==='GET'&&path==='/api/review-exports'){
    if([...url.searchParams.keys()].length)throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,reviewExportList(db,s.persona.tenant,s.persona.user));return;
   }
   if(method==='GET'&&['/api/review-exports/item','/api/review-exports/download'].includes(path)){
    const download=path.endsWith('/download'),keys=[...url.searchParams.keys()],id=url.searchParams.get('id');
    if(keys.length!==(download?2:1)||!keys.includes('id')||download&&!keys.includes('format')||!id||!/^\d{1,12}$/.test(id))throw new PortalError(400,'INVALID_EXPORT_QUERY');
    if(!download){send(res,200,reviewExportItem(db,s.persona.tenant,s.persona.user,Number(id)));return;}
    const file=reviewExportDownload(db,s.persona.tenant,s.persona.user,Number(id),url.searchParams.get('format'));
    res.writeHead(200,{...secureHeaders,'Content-Type':file.type,'Content-Disposition':'attachment; filename="'+file.filename+'"','Content-Length':String(file.bytes.length)});res.end(file.bytes);return;
   }
   if(method==='POST'&&path==='/api/review-exports/ack'){
    if(s.persona.mode!=='customer')throw new PortalError(403,'CUSTOMER_FIXTURE_REQUIRED');
    throttle(s.key+':action',20);const b=await body(req);active();
    if(!exact(b,['export_id','snapshot_sha256']))throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,acknowledgeReviewExport(db,s.persona.tenant,s.persona.user,b.export_id,b.snapshot_sha256));return;
   }
   if(s.persona.mode!=='admin')throw new PortalError(403,'ADMIN_FIXTURE_REQUIRED');
   if(controlled&&method==='POST'&&(path==='/api/stage'||path.startsWith('/api/ocr/')||path==='/api/jobs/schedule'))throw new PortalError(409,'CONTROLLED_SCOPE_PATH_DISABLED');
   if(method==='GET'&&path==='/api/jobs'){
    if([...url.searchParams.keys()].length)throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,{...jobs.list(s.persona.tenant,s.persona.user),automatic_worker:!!options.scheduler});return;
   }
   if(method==='GET'&&path==='/api/jobs/older'){
    const before=url.searchParams.get('before_id');if([...url.searchParams.keys()].length!==1||!before||!/^[1-9][0-9]{0,11}$/.test(before))throw new PortalError(400,'INVALID_JOB_QUERY');
    send(res,200,{...jobs.list(s.persona.tenant,s.persona.user,Number(before)),automatic_worker:!!options.scheduler});return;
   }
   if(method==='GET'&&path==='/api/jobs/history'){
    const id=url.searchParams.get('id');if([...url.searchParams.keys()].length!==1||!id||!/^\d{1,12}$/.test(id))throw new PortalError(400,'INVALID_JOB_QUERY');
    send(res,200,jobs.timeline(s.persona.tenant,s.persona.user,Number(id)));return;
   }
   if(method==='POST'&&['/api/jobs/enqueue','/api/jobs/schedule','/api/jobs/tick','/api/jobs/cancel','/api/jobs/retry'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req);active();const t=s.persona.tenant,a=s.persona.user;
    if(path.endsWith('/enqueue')&&exact(b,['request_id','mode','as_of','due_ms'])){send(res,200,jobs.enqueue(t,a,b));return;}
    if(path.endsWith('/schedule')&&exact(b,['expected_version','enabled','mode','interval_minutes','first_due_ms'])){send(res,200,jobs.configure(t,a,b));return;}
    if(path.endsWith('/tick')&&exact(b,[])){send(res,200,jobs.tick(t,a));return;}
    if((path.endsWith('/cancel')||path.endsWith('/retry'))&&exact(b,['job_id','expected_version'])){send(res,200,jobs.control(t,a,b.job_id,b.expected_version,path.endsWith('/cancel')?'cancel':'retry'));return;}
    throw new PortalError(400,'UNEXPECTED_FIELDS');
   }

   if(method==='GET'&&path==='/api/review-exports/preview'){
    if([...url.searchParams.keys()].length)throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,reviewExportPreview(db,s.persona.tenant,s.persona.user));return;
   }
   if(method==='POST'&&path==='/api/review-exports/release'){
    throttle(s.key+':action',20);const b=await body(req);active();
    if(!exact(b,['publication_id','approval_sha256']))throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,withControlledScope(s,()=>releaseReviewExport(db,s.persona.tenant,s.persona.user,b.publication_id,b.approval_sha256)));return;
   }
   if(method==='GET'&&path==='/api/exceptions/history'){
    if([...url.searchParams.keys()].length!==1)throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,exceptionHistory(db,s.persona.tenant,s.persona.user,url.searchParams.get('issue_id')));return;
   }
   if(method==='POST'&&['/api/exceptions/assign','/api/exceptions/state','/api/exceptions/reminders','/api/exceptions/ack'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req);active();const {tenant,user}=s.persona;
    if(path.endsWith('/assign')&&exact(b,['issue_id','expected_version','reviewer_id'])){send(res,200,changeException(db,tenant,user,b.issue_id,b.expected_version,'assigned',b.reviewer_id));return;}
    if(path.endsWith('/state')&&exact(b,['issue_id','expected_version','state'])){send(res,200,changeException(db,tenant,user,b.issue_id,b.expected_version,'state_changed',b.state));return;}
    if(path.endsWith('/reminders')&&exact(b,[])){send(res,200,draftReminders(db,tenant,user));return;}
    if(path.endsWith('/ack')&&exact(b,['notification_id'])){send(res,200,acknowledgeDraft(db,tenant,user,b.notification_id));return;}
    throw new PortalError(400,'UNEXPECTED_FIELDS');
   }
   if(method==='GET'&&path==='/api/ocr/history'){
    const dataset=url.searchParams.get('dataset');if([...url.searchParams.keys()].length!==1||!dataset)throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,ocr.history(s.persona.tenant,s.persona.user,dataset));return;
   }
   if(method==='POST'&&path==='/api/ocr/replace'){
    throttle(s.key+':action',20);const b=await body(req);active();if(!exact(b,['dataset','digest','reason']))throw new PortalError(400,'UNEXPECTED_FIELDS');
    send(res,200,ocr.replace(s.persona.tenant,s.persona.user,b.dataset,b.digest,b.reason));return;
   }
   if(method==='GET'&&['/api/ocr/document','/api/ocr/image'].includes(path)){
    const keys=[...url.searchParams.keys()];if(keys.length!==2||!keys.includes('dataset')||!keys.includes('digest'))throw new PortalError(400,'UNEXPECTED_FIELDS');
    const args=[s.persona.tenant,s.persona.user,url.searchParams.get('dataset'),url.searchParams.get('digest')] as const;
    if(path.endsWith('/image')){const bytes=ocr.image(...args);res.writeHead(200,{...secureHeaders,'Content-Type':'image/png','Content-Length':String(bytes.length)});res.end(bytes);return;}
    send(res,200,ocr.document(...args));return;
   }
   if(method==='POST'&&['/api/ocr/prepare','/api/ocr/review','/api/ocr/return'].includes(path)){
    throttle(s.key+':action',20);const b=await body(req,path==='/api/ocr/review'?8192:2048);active();
    const args=[s.persona.tenant,s.persona.user,b.dataset] as const;
    if(path.endsWith('/prepare')&&exact(b,['dataset'])){send(res,200,ocr.prepare(...args));return;}
    if(path.endsWith('/review')&&exact(b,['dataset','digest','decisions'])){send(res,200,ocr.verify(...args,b.digest,b.decisions));return;}
    if(path.endsWith('/return')&&exact(b,['dataset','digest','reason'])){send(res,200,ocr.requestReplacement(...args,b.digest,b.reason));return;}
    throw new PortalError(400,'UNEXPECTED_FIELDS');
   }
   if(method==='POST'&&path==='/api/ocr/import'){throttle(s.key+':action',20);const b=await body(req);active();if(!exact(b,['as_of'])||typeof b.as_of!=='string')throw new PortalError(400,'INVALID_AS_OF');send(res,200,importReviewed(s,b.as_of));return;}
   if(method==='POST'&&path==='/api/stage'){throttle(s.key+':action',20);const b=await body(req);active();if(!exact(b,[]))throw new PortalError(400,'NO_EXTERNAL_FILES');send(res,200,stage(s));return;}
   if(method==='POST'&&path==='/api/promote'){throttle(s.key+':action',20);const b=await body(req);active();if(!exact(b,[]))throw new PortalError(400,'UNEXPECTED_FIELDS');send(res,200,withControlledScope(s,()=>promote(s)));return;}
   if(method==='POST'&&path==='/api/reconcile'){throttle(s.key+':action',20);const b=await body(req);active();if(!exact(b,['as_of'])||typeof b.as_of!=='string')throw new PortalError(400,'INVALID_AS_OF');send(res,200,withControlledScope(s,()=>reconcile(s,String(b.as_of))));return;}
   if(method==='GET'&&path==='/api/evidence'){
    const f=finding(s,url.searchParams.get('run_id')??'',url.searchParams.get('issue_id')??'',true);
    const rows=f.evidence.map(e=>{const r=db.prepare('SELECT r.body,s.sha256 FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id WHERE r.tenant_id=? AND r.dataset=? AND r.row_key=? AND r.revision=? AND r.source_id=? AND r.source_row=?').get(s.persona.tenant,e.dataset,e.row_key,e.revision,e.source_id,e.source_row);if(!r||r.sha256!==e.source_sha256)throw new PortalError(422,'EVIDENCE_UNAVAILABLE');const lineage=db.prepare(`SELECT l.dataset,l.review_digest,l.approval_digest,l.upload_id,l.batch_id,pr.disposition,
     json_extract(d.receipt_json,'$.original_sha') AS original_sha,json_extract(d.receipt_json,'$.image_sha') AS image_sha,
     json_extract(v.approval_json,'$.derived_sha') AS derived_sha
     FROM promotion_rows pr JOIN ocr_import_links l ON l.tenant_id=pr.tenant_id AND l.upload_id=pr.upload_id
     JOIN ocr_documents d ON d.tenant_id=l.tenant_id AND d.dataset=l.dataset AND d.review_digest=l.review_digest
     JOIN ocr_review_events v ON v.tenant_id=l.tenant_id AND v.dataset=l.dataset AND v.approval_digest=l.approval_digest
     WHERE pr.tenant_id=? AND pr.dataset=? AND pr.row_key=? AND pr.revision=?`).all(s.persona.tenant,e.dataset,e.row_key,e.revision);
    return {...e,data:JSON.parse(String(r.body)),...(lineage.length?{ocr_lineage:lineage}:{})}});
    send(res,200,{evidence:rows});return;
   }
   if(method==='POST'&&path==='/api/review'){
    throttle(s.key+':action',20);
    const b=await body(req);if(!exact(b,['run_id','issue_id','state'])||typeof b.run_id!=='string'||typeof b.issue_id!=='string'||typeof b.state!=='string'||!['reviewed','needs_evidence','reopened'].includes(b.state))throw new PortalError(400,'INVALID_REVIEW');
    active();
    finding(s,b.run_id,b.issue_id);
    const previous=db.prepare('SELECT state FROM finding_reviews WHERE tenant_id=? AND run_id=? AND issue_id=? ORDER BY id DESC LIMIT 1').get(s.persona.tenant,b.run_id,b.issue_id);
    if(previous?.state===b.state){send(res,200,{review_state:b.state,candidate_status:'candidate_review',duplicate:true});return;}
    db.exec('BEGIN IMMEDIATE');
    try{db.prepare('INSERT INTO finding_reviews(tenant_id,run_id,issue_id,actor_id,state,created_ms) VALUES(?,?,?,?,?,?)').run(s.persona.tenant,b.run_id,b.issue_id,s.persona.user,String(b.state),Date.now());
    db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(s.persona.tenant,s.persona.user,'fixture_candidate_review',b.issue_id,'allowed');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
    send(res,200,{review_state:b.state,candidate_status:'candidate_review'});return;
   }
   throw new PortalError(404,'NOT_FOUND');
  }catch(e){if(!res.headersSent)send(res,e instanceof PilotScopeError?e.status:e instanceof EvidenceRequestError?e.status:e instanceof OperationsError?e.status:e instanceof OnboardingError?e.status:e instanceof JobError?e.status:e instanceof ReviewExportError?e.status:e instanceof ExceptionError?e.status:e instanceof OCRQueueError?e.status:e instanceof PortalError?e.status:500,{error:e instanceof PilotScopeError||e instanceof EvidenceRequestError||e instanceof OperationsError||e instanceof OnboardingError||e instanceof JobError||e instanceof ReviewExportError||e instanceof ExceptionError||e instanceof OCRQueueError||e instanceof PortalError?e.message:'LOCAL_PORTAL_ERROR'},e instanceof PortalError&&e.status===429?{'Retry-After':'60'}:e instanceof PortalError&&e.status===413?{'Connection':'close'}:{});else res.end()}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;server.maxHeadersCount=40;server.maxConnections=32;server.maxRequestsPerSocket=100;
 // Explicit local opt-in only. Each poll handles one due job per fixture tenant.
 const timer=options.scheduler?setInterval(()=>{for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']])try{jobs.tick(p.tenant,p.user)}catch(e){if(!(e instanceof JobError&&e.status===403))console.error('LOCAL_RECONCILIATION_TICK_FAILED')}},options.pollMs??5000):undefined;
 timer?.unref();
 return {server,db,jobs,close:async()=>{if(timer)clearInterval(timer);await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));db.close()}};

}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 const controlled=process.argv.includes('--controlled');
 const portal=createPortal(!controlled&&!process.argv.includes('--empty'),controlled?resolve('private-controlled-data'):process.argv.includes('--persistent')?resolve('private-data'):undefined,{controlled,scheduler:process.argv.includes('--scheduler')}),port=Number(process.env.PORT??4173);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
 portal.server.listen(port,'127.0.0.1',()=>console.log('Synthetic ImportClose portal: http://127.0.0.1:'+port));
}
