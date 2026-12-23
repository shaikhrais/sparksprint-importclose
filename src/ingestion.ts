import type {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {SCHEMAS,type Dataset} from './contract.ts';
import {parseCsv,CsvError,LIMITS,type ParsedCsv} from './csv.ts';
type Result={status:number,body:Record<string,unknown>};
type Request={dataset:string,filename:string,mime:string,bytes:Uint8Array,fixture_only:boolean};
type Lease={tenant_id:string,id:string,upload_id:string,lease_token:string,attempts:number};
const MAX_ATTEMPTS=3,LEASE_MS=30000;
const hash=(v:Uint8Array)=>createHash('sha256').update(v).digest('hex');
import {transaction as tx} from './transaction.ts';
const respond=(status:number,body:Record<string,unknown>):Result=>({status,body});
function authorized(db:DatabaseSync,tenant:string,actor:string){
 return !!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role IN ('customer_admin','analyst')").get(tenant,actor);
}
function audit(db:DatabaseSync,tenant:string,actor:string,operation:string,target:string){
 db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(tenant,actor,operation,target,'allowed');
}
export function submitFixtureUpload(db:DatabaseSync,tenant:string,actor:string,r:Request,now=Date.now()):Result{
 if(!authorized(db,tenant,actor))return respond(403,{error:'forbidden'});
 if(!r||r.fixture_only!==true)return respond(400,{error:'SYNTHETIC_ONLY'});
 if(!Object.hasOwn(SCHEMAS,r.dataset))return respond(400,{error:'UNKNOWN_DATASET'});
 if(typeof r.filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\.csv$/i.test(r.filename)||r.filename.includes('..')||r.mime!=='text/csv')return respond(415,{error:'CSV_ONLY'});
 if(!(r.bytes instanceof Uint8Array)||r.bytes.byteLength<1||r.bytes.byteLength>LIMITS.bytes)return respond(413,{error:'SIZE_LIMIT'});
 // Hash exact bytes including BOM/line endings; duplicates scoped by tenant and dataset.
 const sha=hash(r.bytes);
 return tx(db,()=>{
  const old=db.prepare('SELECT id,status FROM source_uploads WHERE tenant_id=? AND dataset=? AND sha256=?').get(tenant,r.dataset,sha);
  if(old){audit(db,tenant,actor,'upload_duplicate',String(old.id));return respond(200,{upload_id:old.id,status:old.status,duplicate:true,fixture_only:true})}
  const id=randomUUID(),job=randomUUID();
  db.prepare('INSERT INTO source_uploads(tenant_id,id,dataset,submitted_by,filename,sha256,byte_count,payload,mime,fixture_only,status,created_ms) VALUES(?,?,?,?,?,?,?,?,?,1,?,?)').run(tenant,id,r.dataset,actor,r.filename,sha,r.bytes.byteLength,r.bytes,r.mime,'quarantined',now);
  db.prepare('INSERT INTO ingestion_jobs(tenant_id,id,upload_id,state,available_ms) VALUES(?,?,?,?,?)').run(tenant,job,id,'queued',now);
  audit(db,tenant,actor,'upload_quarantined',id);
  return respond(202,{upload_id:id,job_id:job,status:'quarantined',duplicate:false,fixture_only:true});
 });
}
export function uploadStatus(db:DatabaseSync,tenant:string,actor:string,id:string):Result{
 if(!authorized(db,tenant,actor))return respond(403,{error:'forbidden'});
 const row=db.prepare('SELECT u.id,u.dataset,u.sha256,u.byte_count,u.status,u.row_count,u.schema_status,u.potential_formula_count,u.rejection_code,j.state AS job_state,j.attempts FROM source_uploads u JOIN ingestion_jobs j ON j.tenant_id=u.tenant_id AND j.upload_id=u.id WHERE u.tenant_id=? AND u.id=?').get(tenant,id);
 if(!row)return respond(404,{error:'not found'});
 audit(db,tenant,actor,'upload_status',id);
 return respond(200,{...row,fixture_only:true}); // Never return bytes or raw cells.
}
export function claimNext(db:DatabaseSync,now=Date.now(),scope?:{tenant:string;upload:string}):Lease|null{
 return tx(db,()=>{
  const where=scope?' AND tenant_id=? AND upload_id=?':'',args=scope?[scope.tenant,scope.upload]:[];
  // Expired leases survive restart. A final crashed attempt becomes manual review, not success.
  const dead=db.prepare("SELECT tenant_id,id,upload_id FROM ingestion_jobs WHERE state='running' AND lease_until_ms<=? AND attempts>=?"+where).all(now,MAX_ATTEMPTS,...args);
  for(const j of dead){
   db.prepare("UPDATE ingestion_jobs SET state='dead',lease_token=NULL,lease_until_ms=NULL,last_error='LEASE_EXPIRED' WHERE tenant_id=? AND id=?").run(j.tenant_id,j.id);
   db.prepare("UPDATE source_uploads SET status='manual_review',rejection_code='LEASE_EXPIRED' WHERE tenant_id=? AND id=?").run(j.tenant_id,j.upload_id);
  }
  db.prepare("UPDATE ingestion_jobs SET state='queued',lease_token=NULL,lease_until_ms=NULL,available_ms=?,last_error='LEASE_EXPIRED' WHERE state='running' AND lease_until_ms<=? AND attempts<?"+where).run(now,now,MAX_ATTEMPTS,...args);
  const j=db.prepare("SELECT tenant_id,id,upload_id,attempts FROM ingestion_jobs WHERE state='queued' AND available_ms<=? AND attempts<?"+where+" ORDER BY available_ms,id LIMIT 1").get(now,MAX_ATTEMPTS,...args);
  if(!j)return null;
  const token=randomUUID();
  db.prepare("UPDATE ingestion_jobs SET state='running',attempts=attempts+1,lease_token=?,lease_until_ms=? WHERE tenant_id=? AND id=?").run(token,now+LEASE_MS,j.tenant_id,j.id);
  return {tenant_id:String(j.tenant_id),id:String(j.id),upload_id:String(j.upload_id),attempts:Number(j.attempts)+1,lease_token:token};
 });
}
function active(db:DatabaseSync,l:Lease,now:number){return !!db.prepare("SELECT 1 FROM ingestion_jobs WHERE tenant_id=? AND id=? AND upload_id=? AND state='running' AND lease_token=? AND lease_until_ms>?").get(l.tenant_id,l.id,l.upload_id,l.lease_token,now)}
export function completeLease(db:DatabaseSync,l:Lease,parse:(b:Uint8Array)=>ParsedCsv=parseCsv,now=Date.now()):string{
 if(!active(db,l,now))return 'stale';
 const source=db.prepare('SELECT payload,sha256,dataset,submitted_by FROM source_uploads WHERE tenant_id=? AND id=?').get(l.tenant_id,l.upload_id);
 if(!source)throw Error('source missing');
 let parsed:ParsedCsv|undefined,code:string|undefined,transient=false;
 try{
  const bytes=source.payload as Uint8Array;
  if(hash(bytes)!==source.sha256)throw new CsvError('HASH_MISMATCH');
  parsed=parse(bytes);
 }catch(e){if(e instanceof CsvError)code=e.code;else{code='PROCESSING_ERROR';transient=true}}
 return tx(db,()=>{
  if(!active(db,l,now))return 'stale';
  if(code){
   const retry=transient&&l.attempts<MAX_ATTEMPTS;
   const state=retry?'queued':transient?'dead':'rejected';
   db.prepare('UPDATE ingestion_jobs SET state=?,lease_token=NULL,lease_until_ms=NULL,last_error=?,available_ms=? WHERE tenant_id=? AND id=?').run(state,code,retry?now+1000*2**(l.attempts-1):now,l.tenant_id,l.id);
   if(!retry)db.prepare('UPDATE source_uploads SET status=?,rejection_code=? WHERE tenant_id=? AND id=?').run(transient?'manual_review':'rejected',code,l.tenant_id,l.upload_id);
   audit(db,l.tenant_id,String(source.submitted_by),'ingestion_'+state,l.upload_id);
   return state;
  }
  const p=parsed!;
  const expected=Object.keys(SCHEMAS[source.dataset as Dataset]);
  const schema=expected.length===p.headers.length&&expected.every(h=>p.headers.includes(h))?'known':'mapping_needed';
  for(const [i,r] of p.rows.entries())db.prepare('INSERT INTO staged_csv_rows(tenant_id,upload_id,row_no,cells,formula_count) VALUES(?,?,?,?,?)').run(l.tenant_id,l.upload_id,i+2,JSON.stringify(r),p.formulaCounts[i]);
  db.prepare("UPDATE source_uploads SET status='ready_for_mapping',header_json=?,schema_status=?,row_count=?,potential_formula_count=? WHERE tenant_id=? AND id=?").run(JSON.stringify(p.headers),schema,p.rows.length,p.potentialFormulaCount,l.tenant_id,l.upload_id);
  db.prepare("UPDATE ingestion_jobs SET state='succeeded',lease_token=NULL,lease_until_ms=NULL,last_error=NULL WHERE tenant_id=? AND id=?").run(l.tenant_id,l.id);
  audit(db,l.tenant_id,String(source.submitted_by),'ingestion_staged',l.upload_id);
  return 'succeeded';
 });
}
export function runNext(db:DatabaseSync,now=Date.now(),parse=parseCsv){const lease=claimNext(db,now);return lease?completeLease(db,lease,parse,now):'idle'}

// Process only the explicit tenant upload during a transactional intake.
export function runForUpload(db:DatabaseSync,tenant:string,upload:string,now=Date.now()){const lease=claimNext(db,now,{tenant,upload});return lease?completeLease(db,lease,parseCsv,now):'idle'}
