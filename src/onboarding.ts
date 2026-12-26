// Controlled fixture-only intake; no upload API, real consent, or production authorization.
import type {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {SCHEMAS,type Dataset} from './contract.ts';
import {transaction} from './transaction.ts';
import {parseCsv} from './csv.ts';
const PERSONAS={'TENANT-DEMO-A':{fixture:'exception',admin:'PORTAL_ADMIN_A',customer:'ALICE'},'TENANT-DEMO-B':{fixture:'clean',admin:'PORTAL_ADMIN_B',customer:'BOB'}} as const;
type Tenant=keyof typeof PERSONAS;
type State='proposed'|'authorized'|'accepted'|'intake_verified'|'revoked';
type Event={tenant_id:string,version:number,state:State,actor_id:string,created_ms:number,expires_ms:number,scope_sha:string,intake_sha:string|null};
type Requirement={dataset:Dataset,filename:string,row_count:number,sha256:string,format:'normalized_fixture_csv',purpose:string,fields:string[]};
const LEASE=7*86400000;
const purposes:Record<Dataset,string>={
 suppliers:'Supplier identity and certificate evidence',purchase_orders:'Ordered items, quantity and unit price',invoices:'Supplier invoice quantity and value',shipments:'Shipment quantities and estimated/actual arrival',inspections:'Inspection result and defect count',documents:'Versioned shipment document metadata',freight:'Quoted and actual freight charges',customs:'Declaration and duty/tax evidence only',receipts:'Received, damaged and accepted units',statements:'Broker statement totals',postings:'Posted accounting entries',broker_lines:'Itemized broker charges',ledger:'Ledger account and reference matching',payments:'Payment references and values only',cost_policies:'Approved cost allocation policy',cost_components:'Landed cost component evidence'
};
export class OnboardingError extends Error{status:number;constructor(status:number,code:string){super(code);this.status=status}}
const fail=(status:number,code:string):never=>{throw new OnboardingError(status,code)};
const sha=(b:string|Uint8Array)=>createHash('sha256').update(b).digest('hex');
const epoch=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function persona(tenant:string){const p=PERSONAS[tenant as Tenant];if(!p)fail(403,'ONBOARDING_SCOPE_DENIED');return p}
function actor(db:DatabaseSync,tenant:string,user:string,role?:'admin'|'customer'){
 const p=persona(tenant);
 if((role?user!==p[role]:user!==p.admin&&user!==p.customer)||!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role='customer_admin'").get(tenant,user))fail(403,'ONBOARDING_SCOPE_DENIED');
}
function requirements(tenant:string):Requirement[]{
 const p=persona(tenant),dir=new URL('../fixtures/'+p.fixture+'/',import.meta.url),m=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
 if(m.fixture_only!==true||m.tenant_id!==tenant||!Array.isArray(m.files)||m.files.length!==Object.keys(SCHEMAS).length)fail(422,'ONBOARDING_MANIFEST_INVALID');
 return (Object.keys(SCHEMAS) as Dataset[]).sort().map(dataset=>{
  const matches=m.files.filter((f:any)=>f.dataset===dataset),f=matches[0],filename=dataset+'.csv';
  if(matches.length!==1||f.tenant_id!==tenant||f.filename!==filename||f.format!=='normalized_fixture_csv'||!hash(f.sha256)||!Number.isSafeInteger(f.row_count)||f.row_count<0||sha(readFileSync(new URL(filename,dir)))!==f.sha256)fail(422,'ONBOARDING_MANIFEST_INVALID');
  return {dataset,filename,row_count:f.row_count,sha256:f.sha256,format:'normalized_fixture_csv',purpose:purposes[dataset],fields:Object.keys(SCHEMAS[dataset])};
 });
}
const scopeHash=(tenant:string,expiry:number,list:Requirement[])=>sha(JSON.stringify({schema:1,tenant,purpose:'read_only_fixture_reconciliation',fixture_as_of:'2026-12-23',expires_ms:expiry,sources:list}));
const events=(db:DatabaseSync,t:string)=>db.prepare('SELECT * FROM onboarding_events WHERE tenant_id=? ORDER BY version').all(t) as unknown as Event[];
const latest=(db:DatabaseSync,t:string)=>db.prepare('SELECT * FROM onboarding_events WHERE tenant_id=? ORDER BY version DESC LIMIT 1').get(t) as unknown as Event|undefined;
function receipt(db:DatabaseSync,t:string,req:Requirement[],exactRows=false){
 const refs=req.map(r=>{
  const x=db.prepare("SELECT u.id,u.sha256,u.row_count,u.filename,u.payload,u.status,j.state,(SELECT count(*) FROM staged_csv_rows s WHERE s.tenant_id=u.tenant_id AND s.upload_id=u.id) AS staged_rows FROM source_uploads u JOIN ingestion_jobs j ON j.tenant_id=u.tenant_id AND j.upload_id=u.id WHERE u.tenant_id=? AND u.dataset=? AND u.sha256=?").get(t,r.dataset,r.sha256);
  if(!x||x.filename!==r.filename||x.status!=='ready_for_mapping'||x.state!=='succeeded'||x.row_count!==r.row_count||x.staged_rows!==r.row_count||sha(x.payload as Uint8Array)!==r.sha256)fail(422,'ONBOARDING_INTAKE_INCOMPLETE');
  if(exactRows){
   const parsed=parseCsv(x.payload as Uint8Array),rows=db.prepare('SELECT row_no,cells,formula_count FROM staged_csv_rows WHERE tenant_id=? AND upload_id=? ORDER BY row_no').all(t,x.id);
   if(rows.length!==parsed.rows.length||rows.some((row,i)=>row.row_no!==i+2||row.cells!==JSON.stringify(parsed.rows[i])||row.formula_count!==parsed.formulaCounts[i]))fail(422,'ONBOARDING_INTAKE_INTEGRITY');
  }
  return [r.dataset,x.id,r.sha256,r.row_count];
 });
 return sha(JSON.stringify(refs));
}
function append(db:DatabaseSync,e:Event){
 db.prepare('INSERT INTO onboarding_events VALUES(?,?,?,?,?,?,?,?)').run(e.tenant_id,e.version,e.state,e.actor_id,e.created_ms,e.expires_ms,e.scope_sha,e.intake_sha);
 db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?, 'allowed')").run(e.tenant_id,e.actor_id,'fixture_onboarding_'+e.state,e.scope_sha);
}
const transitions:Record<State,State[]>={proposed:['authorized','revoked'],authorized:['accepted','revoked'],accepted:['intake_verified','revoked'],intake_verified:['revoked'],revoked:[]};
export function createOnboarding(db:DatabaseSync,clock=Date.now){
 function view(t:string,a:string){
  actor(db,t,a);const req=requirements(t),last=latest(db,t),now=clock();
  const expired=!!last&&last.state!=='revoked'&&now>=last.expires_ms;
  const blocked=!!db.prepare('SELECT 1 FROM ocr_import_links WHERE tenant_id=? LIMIT 1').get(t);
  return {fixture_only:true,live_admission:false,mode:a===persona(t).admin?'admin':'customer',state:last?(expired?'expired':last.state):'not_started',version:last?.version??0,scope_sha256:last?.scope_sha??null,expires_ms:last?.expires_ms??null,fixture_as_of:'2026-12-23',scope:'read_only_fixture_reconciliation',source_mode:'bundled_csv_only',source_requirements:req,source_count:req.length,expected_rows:req.reduce((n,r)=>n+r.row_count,0),intake_ready:!!last&&!expired&&last.state==='accepted'&&!blocked,intake_blocked_by_ocr:blocked,intake_verified:!!last&&!expired&&last.state==='intake_verified',history:events(db,t).slice(-50).map(e=>({version:e.version,state:e.state,role:e.actor_id===persona(t).admin?'admin':'customer',created_ms:e.created_ms,expires_ms:e.expires_ms,scope_sha256:e.scope_sha,intake_sha256:e.intake_sha}))};
 }
 function currentIntakeBinding(t:string,a:string){
  actor(db,t,a);const p=persona(t);actor(db,t,p.customer,'customer');actor(db,t,p.admin,'admin');
  const last=latest(db,t),req=requirements(t),now=clock();
  if(!last||last.state!=='intake_verified'||!epoch(now)||now<last.created_ms||now>=last.expires_ms||last.scope_sha!==scopeHash(t,last.expires_ms,req))fail(409,'CONTROLLED_INTAKE_REQUIRED');
  if(db.prepare('SELECT 1 FROM ocr_import_links WHERE tenant_id=? LIMIT 1').get(t)||last.intake_sha!==receipt(db,t,req,true))fail(422,'CONTROLLED_INTAKE_INTEGRITY');
  validateOnboardingStorage(db);
  return {onboarding_version:last.version,scope_sha:last.scope_sha,intake_sha:last.intake_sha!,expires_ms:last.expires_ms};
 }
 function assertCurrentIntake(t:string,a:string){currentIntakeBinding(t,a);return true}
 function change(t:string,a:string,action:'propose'|'authorize'|'accept'|'intake'|'revoke',input:Record<string,unknown>,stage?:()=>unknown){
  actor(db,t,a,action==='authorize'||action==='revoke'?'customer':'admin');
  return transaction(db,()=>{
   const req=requirements(t),p=latest(db,t),now=clock(),v=input.expected_version;
   if(!epoch(now)||!epoch(v))fail(400,'INVALID_ONBOARDING_VERSION');
   if(v!==(p?.version??0))fail(409,'STALE_ONBOARDING_VERSION');
   if(p&&now<p.created_ms)fail(409,'ONBOARDING_CLOCK_REVERSED');
   if(action==='propose'){
    if(p&&p.state!=='revoked'&&now<p.expires_ms)fail(409,'ONBOARDING_ACTIVE_SCOPE');
    const expiry=now+LEASE;if(!epoch(expiry))fail(400,'INVALID_ONBOARDING_EXPIRY');
    append(db,{tenant_id:t,actor_id:a,version:Number(v)+1,state:'proposed',created_ms:now,expires_ms:expiry,scope_sha:scopeHash(t,expiry,req),intake_sha:null});
   }else{
    if(!p||!hash(input.scope_sha256)||input.scope_sha256!==p.scope_sha||p.scope_sha!==scopeHash(t,p.expires_ms,req))fail(409,'ONBOARDING_SCOPE_MISMATCH');
    if(action!=='revoke'&&now>=p.expires_ms)fail(409,'ONBOARDING_EXPIRED');
    const state:State=action==='authorize'?'authorized':action==='accept'?'accepted':action==='intake'?'intake_verified':'revoked';
    if(!transitions[p.state].includes(state))fail(409,'ONBOARDING_TRANSITION_DENIED');
    if((action==='authorize'||action==='accept')&&input.confirm!==true)fail(400,'ONBOARDING_CONFIRMATION_REQUIRED');
    let intake_sha:string|null=null;
    if(action==='intake'){
     // CSV-only scope does not silently authorize amended OCR sources. Legacy demo remains separate.
     if(db.prepare('SELECT 1 FROM ocr_import_links WHERE tenant_id=? LIMIT 1').get(t))fail(409,'ONBOARDING_OCR_OUTSIDE_SCOPE');
     if(!stage)fail(422,'ONBOARDING_STAGE_UNAVAILABLE');
     stage();intake_sha=receipt(db,t,req);
    }
    append(db,{tenant_id:t,actor_id:a,version:Number(v)+1,state,created_ms:now,expires_ms:p.expires_ms,scope_sha:p.scope_sha,intake_sha});
   }
   return view(t,a);
  });
 }
 return {view,change,assertCurrentIntake,currentIntakeBinding};
}
export function validateOnboardingStorage(db:DatabaseSync){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<13)return;
 for(const row of db.prepare('SELECT DISTINCT tenant_id FROM onboarding_events').all()){
  const t=String(row.tenant_id),p=persona(t),req=requirements(t);let prev:Event|undefined;
  for(const e of events(db,t)){
   if(e.version!==(prev?.version??0)+1||!epoch(e.created_ms)||!epoch(e.expires_ms)||e.created_ms<(prev?.created_ms??0)||e.scope_sha!==scopeHash(t,e.expires_ms,req)||e.actor_id!==(e.state==='authorized'||e.state==='revoked'?p.customer:p.admin))fail(422,'ONBOARDING_STORAGE_INTEGRITY');
   if(e.state==='proposed'){
    if(e.expires_ms!==e.created_ms+LEASE||prev&&prev.state!=='revoked'&&e.created_ms<prev.expires_ms)fail(422,'ONBOARDING_STORAGE_INTEGRITY');
   }else if(!prev||e.scope_sha!==prev.scope_sha||e.expires_ms!==prev.expires_ms||!transitions[prev.state].includes(e.state)||e.state!=='revoked'&&e.created_ms>=e.expires_ms)fail(422,'ONBOARDING_STORAGE_INTEGRITY');
   if(e.state==='intake_verified'?e.intake_sha!==receipt(db,t,req):e.intake_sha!==null)fail(422,'ONBOARDING_STORAGE_INTEGRITY');
   prev=e;
  }
 }
}
