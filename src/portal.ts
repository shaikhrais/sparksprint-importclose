// Local, explicitly fictional portal. No external exposure, arbitrary uploads, or production credentials.
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {SCHEMAS,LAYERS,validCell,type Dataset} from './contract.ts';
import {openLocal,loadFixtures,createLocalService} from './store.ts';
import {runNext} from './ingestion.ts';
import type {MappingSpec,Selection} from './mapping.ts';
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
type Dict=Record<string,unknown>;
const obj=(x:unknown):Dict=>x&&typeof x==='object'&&!Array.isArray(x)?x as Dict:{};
const STATIC:Record<string,[string,string]>={
 '/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/made-in-canada.webp':['made-in-canada.webp','image/webp']
};
class PortalError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
function requireReply(r:{status:number,body:unknown},allowed:number[]){if(!allowed.includes(r.status))throw new PortalError(r.status,String(obj(r.body).error??'FIXTURE_TASK_FAILED'));return obj(r.body)}
const secureHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
function send(res:ServerResponse,status:number,data:unknown,headers:Record<string,string>={}){res.writeHead(status,{...secureHeaders,'Content-Type':'application/json; charset=utf-8',...headers});res.end(JSON.stringify(data))}
async function body(req:IncomingMessage):Promise<Dict>{
 if(req.headers['content-type']!=='application/json')throw new PortalError(415,'JSON_REQUIRED');
 let size=0;const chunks:Buffer[]=[];
 for await(const c of req){const b=Buffer.from(c);size+=b.length;if(size>2048)throw new PortalError(413,'BODY_LIMIT');chunks.push(b)}
 try{const j=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!j||typeof j!=='object'||Array.isArray(j))throw Error();return j}catch{throw new PortalError(400,'INVALID_JSON')}
}
const exact=(o:Dict,keys:string[])=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function createPortal(preload=true){
 const db=openLocal(),service=createLocalService(db);loadFixtures(db,false);
 for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']]){db.prepare('INSERT INTO users(id,enabled) VALUES(?,1)').run(p.user);db.prepare("INSERT INTO memberships(tenant_id,user_id,role,enabled) VALUES(?,?,'customer_admin',1)").run(p.tenant,p.user)}
 const sessions=new Map<string,Session>(),published=new Map<string,{ids:string[],as_of:string}>();
 const currentSession=(req:IncomingMessage)=>{
  const raw=(req.headers.cookie??'').split(';').map(c=>c.trim()).find(c=>c.startsWith('ic_demo='))?.slice(8)??'';
  const s=sessions.get(raw);if(!s||s.expires<=Date.now()){if(s){service.revoke(s.token);sessions.delete(raw)}return null;}
  const member=db.prepare('SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role=?').get(s.persona.user,s.persona.tenant,'customer_admin');return member?{key:raw,...s}:null;
 };
 const rows=(tenant:string)=>db.prepare('SELECT u.id,u.dataset,u.status,u.row_count,u.sha256,j.state AS job_state,m.mapping_version,m.batch_id FROM source_uploads u JOIN ingestion_jobs j ON j.tenant_id=u.tenant_id AND j.upload_id=u.id LEFT JOIN promotion_uploads m ON m.tenant_id=u.tenant_id AND m.upload_id=u.id WHERE u.tenant_id=? ORDER BY u.dataset').all(tenant);
 function stage(s:Session){
  const {persona:p,token}=s,dir=new URL('../fixtures/'+p.fixture+'/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
  for(const dataset of DATASETS){
   const filename=dataset+'.csv',bytes=readFileSync(new URL(filename,dir)),expected=manifest.files.find((f:Dict)=>f.dataset===dataset);
   if(!expected||expected.sha256!==createHash('sha256').update(bytes).digest('hex'))throw new PortalError(422,'FIXTURE_HASH_MISMATCH');
   const up=requireReply(service.upload(token,p.tenant,{dataset,filename,mime:'text/csv',fixture_only:true,bytes}),[200,202]);
   if(up.duplicate!==true&&runNext(db)!=='succeeded')throw new PortalError(422,'FIXTURE_STAGING_FAILED');
  }
  return {sources:rows(p.tenant)};
 }
 function promote(s:Session){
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
  const result=requireReply(service.promoteBatch(token,p.tenant,items),[200,201]);published.delete(p.tenant);
  return {...result,sources:rows(p.tenant)};
 }
 function reconcile(s:Session,asOf:string){
  if(!validCell('date',asOf))throw new PortalError(400,'INVALID_AS_OF');
  const {persona:p,token}=s,sourceRows=rows(p.tenant);
  if(sourceRows.length!==DATASETS.length||sourceRows.some(r=>!r.batch_id))throw new PortalError(409,'PROMOTE_SAMPLE_FILES_FIRST');
  const reports=[service.runProcurement,service.runOperations,service.runCustomsFinance,service.runCostAudit].map(fn=>requireReply(fn(token,p.tenant,asOf),[200,201]));
  const rollup=obj(reports[3].outputs),actual=reports.reduce((n,r)=>n+Number(r.finding_count),0);
  const priorIds=reports.slice(0,3).flatMap(r=>(r.findings as Finding[]).map(f=>f.issue_id)).sort();
  if(actual!==rollup.overall_candidate_count||JSON.stringify(priorIds)!==JSON.stringify(rollup.prior_candidate_ids))throw new PortalError(409,'INCONSISTENT_REPORT_SET');
  published.set(p.tenant,{ids:reports.map(r=>String(r.run_id)),as_of:asOf});return {run_ids:reports.map(r=>r.run_id),as_of:asOf,candidate_count:actual,reused:reports.every(r=>r.duplicate===true)};
 }
 if(preload)for(const p of [PERSONAS['admin-a'],PERSONAS['admin-b']]){
  const token=service.issueFixtureSession(p.user),s={persona:p,token,expires:Date.now()+3600000};try{stage(s);promote(s);reconcile(s,DEMO_DATE)}finally{service.revoke(token)}
 }
 function dashboard(s:Session){
  const {persona:p,token}=s,pub=published.get(p.tenant),sources=rows(p.tenant),reports=pub?pub.ids.map(id=>requireReply(service.getReconciliationRun(token,p.tenant,id),[200])):[];
  const reviewRows=pub?db.prepare('SELECT r.run_id,r.issue_id,r.state,r.created_ms FROM finding_reviews r WHERE r.tenant_id=? AND r.id=(SELECT max(x.id) FROM finding_reviews x WHERE x.tenant_id=r.tenant_id AND x.run_id=r.run_id AND x.issue_id=r.issue_id) ORDER BY r.id').all(p.tenant).filter(r=>pub.ids.includes(String(r.run_id))):[];
  return {mode:p.mode,tenant_name:p.name,fixture:p.fixture,fixture_only:true,as_of:pub?.as_of??DEMO_DATE,reports,reviews:reviewRows,progress:{expected:DATASETS.length,staged:sources.filter(r=>r.job_state==='succeeded').length,promoted:sources.filter(r=>r.batch_id).length,reported:reports.length===4},layers:LAYERS,...(p.mode==='admin'?{sources}: {})};
 }
 function finding(s:Session,runId:string,issueId:string){
  const pub=published.get(s.persona.tenant);if(!pub?.ids.includes(runId))throw new PortalError(404,'NOT_FOUND');
  const row=db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? AND issue_id=?').get(s.persona.tenant,runId,issueId);if(!row)throw new PortalError(404,'NOT_FOUND');return JSON.parse(String(row.finding_json)) as Finding;
 }
 const server=createServer(async(req,res)=>{
  try{
   const host=req.headers.host??'';const address=server.address();if(req.socket.remoteAddress!=='127.0.0.1'||!address||typeof address==='string'||host!=='127.0.0.1:'+address.port)throw new PortalError(403,'LOOPBACK_ONLY');
   const url=new URL(req.url??'/', 'http://'+host),path=url.pathname,method=req.method;
   if(method==='GET'&&Object.hasOwn(STATIC,path)){const [file,type]=STATIC[path];res.writeHead(200,{...secureHeaders,'Content-Type':type});res.end(readFileSync(new URL('../portal/'+file,import.meta.url)));return;}
   if(method==='POST'&&req.headers.origin!=='http://'+host)throw new PortalError(403,'ORIGIN_REQUIRED');
   if(method==='POST'&&path==='/api/session'){
    const b=await body(req);if(!exact(b,['persona'])||typeof b.persona!=='string'||!Object.hasOwn(PERSONAS,b.persona))throw new PortalError(400,'UNKNOWN_FIXTURE_PERSONA');
    const old=currentSession(req);if(old){sessions.delete(old.key);service.revoke(old.token)}
    for(const [k,s] of sessions)if(s.expires<=Date.now()){sessions.delete(k);service.revoke(s.token)}
    if(sessions.size>=32)throw new PortalError(429,'LOCAL_SESSION_LIMIT');
    const p=PERSONAS[b.persona as keyof typeof PERSONAS],token=service.issueFixtureSession(p.user),key=randomBytes(32).toString('hex');sessions.set(key,{persona:p,token,expires:Date.now()+3600000});
    send(res,200,{mode:p.mode,tenant_name:p.name},{'Set-Cookie':'ic_demo='+key+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600'});return;
   }
   const s=currentSession(req);if(!s)throw new PortalError(401,'SIGN_IN_TO_FIXTURE');
   if(method==='GET'&&path==='/api/dashboard'){send(res,200,dashboard(s));return;}
   if(method==='POST'&&path==='/api/logout'){const b=await body(req);if(!exact(b,[]))throw new PortalError(400,'UNEXPECTED_FIELDS');sessions.delete(s.key);service.revoke(s.token);send(res,200,{ok:true},{'Set-Cookie':'ic_demo=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});return;}
   if(s.persona.mode!=='admin')throw new PortalError(403,'ADMIN_FIXTURE_REQUIRED');
   if(method==='POST'&&path==='/api/stage'){const b=await body(req);if(!exact(b,[]))throw new PortalError(400,'NO_EXTERNAL_FILES');send(res,200,stage(s));return;}
   if(method==='POST'&&path==='/api/promote'){const b=await body(req);if(!exact(b,[]))throw new PortalError(400,'UNEXPECTED_FIELDS');send(res,200,promote(s));return;}
   if(method==='POST'&&path==='/api/reconcile'){const b=await body(req);if(!exact(b,['as_of'])||typeof b.as_of!=='string')throw new PortalError(400,'INVALID_AS_OF');send(res,200,reconcile(s,b.as_of));return;}
   if(method==='GET'&&path==='/api/evidence'){
    const f=finding(s,url.searchParams.get('run_id')??'',url.searchParams.get('issue_id')??'');
    const rows=f.evidence.map(e=>{const r=db.prepare('SELECT r.body,s.sha256 FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id WHERE r.tenant_id=? AND r.dataset=? AND r.row_key=? AND r.revision=? AND r.source_id=? AND r.source_row=?').get(s.persona.tenant,e.dataset,e.row_key,e.revision,e.source_id,e.source_row);if(!r||r.sha256!==e.source_sha256)throw new PortalError(422,'EVIDENCE_UNAVAILABLE');return {...e,data:JSON.parse(String(r.body))}});
    send(res,200,{evidence:rows});return;
   }
   if(method==='POST'&&path==='/api/review'){
    const b=await body(req);if(!exact(b,['run_id','issue_id','state'])||typeof b.run_id!=='string'||typeof b.issue_id!=='string'||typeof b.state!=='string'||!['reviewed','needs_evidence','reopened'].includes(b.state))throw new PortalError(400,'INVALID_REVIEW');
    if(currentSession(req)?.key!==s.key)throw new PortalError(401,'SIGN_IN_TO_FIXTURE');
    finding(s,b.run_id,b.issue_id);db.exec('BEGIN IMMEDIATE');
    try{db.prepare('INSERT INTO finding_reviews(tenant_id,run_id,issue_id,actor_id,state,created_ms) VALUES(?,?,?,?,?,?)').run(s.persona.tenant,b.run_id,b.issue_id,s.persona.user,String(b.state),Date.now());
    db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(s.persona.tenant,s.persona.user,'fixture_candidate_review',b.issue_id,'allowed');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
    send(res,200,{review_state:b.state,candidate_status:'candidate_review'});return;
   }
   throw new PortalError(404,'NOT_FOUND');
  }catch(e){if(!res.headersSent)send(res,e instanceof PortalError?e.status:500,{error:e instanceof PortalError?e.message:'LOCAL_PORTAL_ERROR'});else res.end()}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;server.maxHeadersCount=40;
 return {server,db,close:async()=>{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));db.close()}};
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 const portal=createPortal(!process.argv.includes('--empty')),port=Number(process.env.PORT??4173);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
 portal.server.listen(port,'127.0.0.1',()=>console.log('Synthetic ImportClose portal: http://127.0.0.1:'+port));
}
