import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {SCHEMAS,validatePacket,canonicalKey,type Dataset,type Packet,type Row} from './contract.ts';
import {submitFixtureUpload,uploadStatus} from './ingestion.ts';
import {approveMapping,previewUpload,promoteBatch,type MappingSpec,type Selection} from './mapping.ts';
import {runProcurement,runOperations,runCustomsFinance,runCostAudit,getReconciliationRun} from './reconciliation.ts';
type Role='customer_admin'|'analyst'|'warehouse'|'supplier'|'finance'|'customs_reviewer';
type Reply={status:number,body:unknown};
const finance=new Set(['statements','postings','broker_lines','ledger','payments','cost_policies','cost_components']);
const warehouse=new Set(['shipments','receipts','inspections']);
const customs=new Set(['customs','documents','shipments']);
const roleRead=(role:Role,dataset:Dataset)=>role==='customer_admin'||role==='analyst'||role==='finance'&&finance.has(dataset)||role==='warehouse'&&warehouse.has(dataset)||role==='customs_reviewer'&&customs.has(dataset);
// Supplier row-level invite constraints are not implemented yet: role deliberately sees no records.
export function openLocal(path=':memory:'):DatabaseSync{
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');
 const current=Number(db.prepare('PRAGMA user_version').get()?.user_version??0);
 if(current>17){db.close();throw Error('unsupported database version');}
 for(const [version,file] of [[1,'0001_foundation.sql'],[2,'0002_ingestion.sql'],[3,'0003_mapping.sql'],[4,'0004_reconciliation.sql'],[5,'0005_cost_audit.sql'],[6,'0006_portal_reviews.sql'],[7,'0007_portal_publication.sql'],[8,'0008_ocr_intake.sql'],[9,'0009_ocr_versions.sql'],[10,'0010_exception_workflow.sql'],[11,'0011_review_exports.sql'],[12,'0012_reconciliation_jobs.sql'],[13,'0013_onboarding.sql'],[14,'0014_evidence_requests.sql'],[15,'0015_pilot_scope.sql'],[16,'0016_controlled_portal.sql'],[17,'0017_controlled_job_scope.sql']] as const){
  if(current>=version)continue;
  db.exec('BEGIN IMMEDIATE');
  try{db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));if(version===3){
   // Upgrade W02 ordinal keys to canonical business keys, preserving row provenance. Synthetic DB only.
   const old=db.prepare('SELECT tenant_id,dataset,row_key,revision,body FROM canonical_rows').all();
   for(const r of old){const key=canonicalKey(r.dataset as Dataset,JSON.parse(String(r.body)) as Row);if(key!==r.row_key)db.prepare('UPDATE canonical_rows SET row_key=? WHERE tenant_id=? AND dataset=? AND row_key=? AND revision=?').run(key,r.tenant_id,r.dataset,r.row_key,r.revision)}
  }
  db.exec('PRAGMA user_version='+version);db.exec('COMMIT')}
  catch(e){db.exec('ROLLBACK');db.close();throw e}
 }
 return db;
}
export function seedSynthetic(db:DatabaseSync,packet:Packet,manifest:{tenant_id:string,fixture_only:boolean,files:{dataset:Dataset,filename:string,row_count:number,sha256:string,tenant_id:string}[]},readSource:(filename:string)=>Buffer){
 if(validatePacket(packet).length||manifest.tenant_id!==packet.tenant_id||!manifest.fixture_only||manifest.files.length!==Object.keys(SCHEMAS).length)throw Error('invalid synthetic fixture');
 const sets=new Set<string>(),verified=[];
 for(const f of manifest.files){
  if(!Object.hasOwn(SCHEMAS,f.dataset)||sets.has(f.dataset)||f.filename!==f.dataset+'.csv'||f.tenant_id!==packet.tenant_id||f.row_count!==packet.datasets[f.dataset].length)throw Error('manifest mismatch');
  const buffer=readSource(f.filename);
  if(createHash('sha256').update(buffer).digest('hex')!==f.sha256)throw Error('hash mismatch');
  // Fixture-only seed verifies source format and exact canonical correspondence.
  const keys=Object.keys(SCHEMAS[f.dataset]),q=(v:unknown)=>'"'+(v===null?'':String(v)).replaceAll('"','""')+'"';
  const expected=[keys.map(q).join(','),...packet.datasets[f.dataset].map(r=>keys.map(k=>q(r[k])).join(','))].join('\r\n')+'\r\n';
  if(!buffer.equals(Buffer.from(expected)))throw Error('source does not match normalized packet');
  sets.add(f.dataset);verified.push(f);
 }
 db.exec('BEGIN');
 try{
 db.prepare('INSERT INTO tenants(id,label,fixture_only) VALUES(?,?,1)').run(packet.tenant_id,packet.tenant_id);
 for(const f of verified){
  const id='SRC-'+f.dataset;
  db.prepare('INSERT INTO source_files(tenant_id,id,dataset,sha256,row_count,stage) VALUES(?,?,?,?,?,?)').run(packet.tenant_id,id,f.dataset,f.sha256,f.row_count,'synthetic_verified');
  for(const [i,row] of packet.datasets[f.dataset].entries())db.prepare('INSERT INTO canonical_rows(tenant_id,dataset,row_key,source_id,source_row,revision,body) VALUES(?,?,?,?,?,1,?)').run(packet.tenant_id,f.dataset,canonicalKey(f.dataset,row),id,i+1,JSON.stringify(row));
 }
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function loadFixtures(db:DatabaseSync,includeCanonical=true){
 if(!includeCanonical){for(const id of ['TENANT-DEMO-A','TENANT-DEMO-B'])db.prepare('INSERT INTO tenants(id,label,fixture_only) VALUES(?,?,1)').run(id,id)}
 if(includeCanonical)for(const name of ['exception','clean']){
 const dir=new URL('../fixtures/'+name+'/',import.meta.url);
 seedSynthetic(db,JSON.parse(readFileSync(new URL('packet.json',dir),'utf8')),JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8')),filename=>readFileSync(new URL(filename,dir)));
 }
 for(const id of ['ALICE','BOB','ANALYST','WAREHOUSE','FINANCE','CUSTOMS','SUPPLIER','DISABLED'])db.prepare('INSERT INTO users(id,enabled) VALUES(?,?)').run(id,id==='DISABLED'?0:1);
 for(const [user,tenant,role] of [
 ['ALICE','TENANT-DEMO-A','customer_admin'],['BOB','TENANT-DEMO-B','customer_admin'],
 ['ANALYST','TENANT-DEMO-A','analyst'],['WAREHOUSE','TENANT-DEMO-A','warehouse'],['FINANCE','TENANT-DEMO-A','finance'],
 ['CUSTOMS','TENANT-DEMO-A','customs_reviewer'],['SUPPLIER','TENANT-DEMO-A','supplier'],['DISABLED','TENANT-DEMO-A','customer_admin']
 ])db.prepare('INSERT INTO memberships(tenant_id,user_id,role,enabled) VALUES(?,?,?,1)').run(tenant,user,role);
}
// QA-only test adapter, not internet-exposed or a production authentication mechanism.
// Principal derived from an opaque, random in-memory token and membership lookup every request.
export function createLocalService(db:DatabaseSync){
 const sessions=new Map<string,{user:string,expires:number}>();
 function issueFixtureSession(user:string,ttlMs=3600000):string{
  const u=db.prepare('SELECT enabled FROM users WHERE id=?').get(user);if(!u||u.enabled!==1)throw Error('disabled or unknown');
  const t=randomBytes(32).toString('hex');sessions.set(t,{user,expires:Date.now()+ttlMs});return t;
 }
 function audit(tenant:string,user:string,op:string,dataset:string|null,outcome:'allowed'|'denied'){
 db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_dataset,outcome) VALUES(?,?,?,?,?)').run(tenant,user,op,dataset,outcome);
 }
 function readRows(token:string,tenant:string,dataset:string):Reply{
  const session=sessions.get(token);if(!session||session.expires<=Date.now())return {status:401,body:{error:'unauthenticated'}};
  const member=db.prepare('SELECT m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1').get(tenant,session.user);
  if(!member)return {status:403,body:{error:'forbidden'}}; // Don't enumerate tenant existence or log customer data.
  if(!Object.hasOwn(SCHEMAS,dataset))return {status:404,body:{error:'not found'}};
  if(!roleRead(member.role as Role,dataset as Dataset)){audit(tenant,session.user,'read_dataset',dataset,'denied');return {status:403,body:{error:'forbidden'}};}
  const rows=db.prepare('SELECT r.row_key,r.revision,r.source_id,r.source_row,r.body FROM canonical_rows r WHERE r.tenant_id=? AND r.dataset=? AND r.revision=(SELECT max(x.revision) FROM canonical_rows x WHERE x.tenant_id=r.tenant_id AND x.dataset=r.dataset AND x.row_key=r.row_key) ORDER BY r.row_key LIMIT 100').all(tenant,dataset).map(r=>({row_key:r.row_key,revision:r.revision,source_id:r.source_id,source_row:r.source_row,data:JSON.parse(String(r.body))}));
  audit(tenant,session.user,'read_dataset',dataset,'allowed');
  return {status:200,body:{dataset,rows,fixture_only:true}};
 }
 function actor(token:string){const s=sessions.get(token);return s&&s.expires>Date.now()?s.user:null}
 function upload(token:string,tenant:string,request:Parameters<typeof submitFixtureUpload>[3],now=Date.now()):Reply{
  const user=actor(token);return user?submitFixtureUpload(db,tenant,user,request,now):{status:401,body:{error:'unauthenticated'}};
 }
 function getUpload(token:string,tenant:string,id:string):Reply{
  const user=actor(token);return user?uploadStatus(db,tenant,user,id):{status:401,body:{error:'unauthenticated'}};
 }
 function approve(token:string,tenant:string,spec:MappingSpec,now=Date.now()):Reply{const user=actor(token);return user?approveMapping(db,tenant,user,spec,now):{status:401,body:{error:'unauthenticated'}}}
 function preview(token:string,tenant:string,uploadId:string,id:string,version:number):Reply{const user=actor(token);return user?previewUpload(db,tenant,user,uploadId,id,version):{status:401,body:{error:'unauthenticated'}}}
 function promote(token:string,tenant:string,items:Selection[],now=Date.now()):Reply{const user=actor(token);return user?promoteBatch(db,tenant,user,items,now):{status:401,body:{error:'unauthenticated'}}}
 function reconcile(token:string,tenant:string,asOf:string,now=Date.now()):Reply{const user=actor(token);return user?runProcurement(db,tenant,user,asOf,now):{status:401,body:{error:'unauthenticated'}}}
 function reconcileOperations(token:string,tenant:string,asOf:string,now=Date.now()):Reply{const user=actor(token);return user?runOperations(db,tenant,user,asOf,now):{status:401,body:{error:'unauthenticated'}}}
 function reconcileCustomsFinance(token:string,tenant:string,asOf:string,now=Date.now()):Reply{const user=actor(token);return user?runCustomsFinance(db,tenant,user,asOf,now):{status:401,body:{error:'unauthenticated'}}}
 function reconcileCostAudit(token:string,tenant:string,asOf:string,now=Date.now()):Reply{const user=actor(token);return user?runCostAudit(db,tenant,user,asOf,now):{status:401,body:{error:'unauthenticated'}}}
 function getRun(token:string,tenant:string,id:string):Reply{const user=actor(token);return user?getReconciliationRun(db,tenant,user,id):{status:401,body:{error:'unauthenticated'}}}
 return {issueFixtureSession,readRows,upload,getUpload,approveMapping:approve,previewUpload:preview,promoteBatch:promote,runProcurement:reconcile,runOperations:reconcileOperations,runCustomsFinance:reconcileCustomsFinance,runCostAudit:reconcileCostAudit,getReconciliationRun:getRun,revoke:(token:string)=>sessions.delete(token)};
}
