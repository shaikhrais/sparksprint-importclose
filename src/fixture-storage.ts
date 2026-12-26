// Local fixture-only persistence and backup. Never use an external or customer database.
import {lstatSync,mkdirSync,openSync,closeSync,readFileSync,writeFileSync,copyFileSync,constants,chmodSync,unlinkSync,existsSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {backup,DatabaseSync} from 'node:sqlite';
import {openLocal} from './store.ts';
import {validateExceptionStorage,syncExceptionPublication} from './exceptions.ts';
import {validateReconciliationJobStorage} from './reconciliation-jobs.ts';
import {validateEvidenceRequestStorage} from './evidence-requests.ts';
import {validatePilotScopeStorage} from './pilot-scope.ts';
import {validateOnboardingStorage} from './onboarding.ts';
import {validateReviewExportStorage} from './review-exports.ts';
import {validateOCRStorage} from './ocr-review.ts';
import {SCHEMAS,canonicalKey,type Packet,type Dataset,type Row} from './contract.ts';
const FIXTURES={'TENANT-DEMO-A':'exception','TENANT-DEMO-B':'clean'} as const;
const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const secure=(path:string,directory:boolean)=>{
 const st=lstatSync(path);if(st.isSymbolicLink()||!(directory?st.isDirectory():st.isFile())||(st.mode&0o077)!==0||typeof process.getuid==='function'&&st.uid!==process.getuid())throw Error('Fixture storage must be private and owned by the local operator');
};
function folder(path:string){
 const absolute=resolve(path);if(!existsSync(absolute))mkdirSync(absolute,{mode:0o700});
 if(realpathSync(absolute)!==absolute)throw Error('Symlinked fixture storage not allowed');
 secure(absolute,true);return absolute;
}
function freshFile(path:string){const fd=openSync(path,'wx',0o600);closeSync(fd)}
function assertIntegrity(db:DatabaseSync){
 const rows=db.prepare('PRAGMA integrity_check').all();if(rows.length!==1||Object.values(rows[0])[0]!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Fixture database integrity check failed');
}
// The exact trusted synthetic datasets and stored digests—not user-supplied fixture flags—define allowed sources.
export function validateFixtureStorage(db:DatabaseSync,strictOCR=true){
 assertIntegrity(db);
 const tenants=db.prepare('SELECT id,fixture_only FROM tenants ORDER BY id').all();
 if(tenants.length!==2||tenants.some(t=>t.fixture_only!==1||!Object.hasOwn(FIXTURES,String(t.id)))||!db.prepare('SELECT 1 FROM portal_fixture_instance WHERE singleton=1 AND fixture_only=1').get())throw Error('Not a portal fixture database');
 const approvedOCR=validateOCRStorage(db,strictOCR);
 validateExceptionStorage(db,strictOCR);
 validateReviewExportStorage(db);
 validateReconciliationJobStorage(db);
 validateOnboardingStorage(db);
 validateEvidenceRequestStorage(db);
 validatePilotScopeStorage(db);
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)>=16&&db.prepare('SELECT 1 FROM controlled_portal_mode').get()){
  for(const table of ['ocr_documents','ocr_import_links','reconcile_jobs','reconcile_job_schedules'])if(db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get())throw Error('Unscoped work in controlled fixture storage');
  for(const table of ['source_uploads','source_files','canonical_rows','portal_publications','review_exports']){
   if(db.prepare("SELECT 1 FROM "+table+" x WHERE NOT EXISTS(SELECT 1 FROM onboarding_events o WHERE o.tenant_id=x.tenant_id AND o.state='intake_verified') LIMIT 1").get())throw Error('Controlled fixture data without verified intake');
  }
 }
 const allowed=new Map<string,{sha:string,packet:Packet}>();
 for(const [tenant,name] of Object.entries(FIXTURES)){
  const dir=new URL('../fixtures/'+name+'/',import.meta.url),packet=JSON.parse(readFileSync(new URL('packet.json',dir),'utf8')) as Packet;
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
  for(const dataset of Object.keys(SCHEMAS)){
   const bytes=readFileSync(new URL(dataset+'.csv',dir));const sha=digest(bytes),entry=manifest.files.find((f:{dataset:string})=>f.dataset===dataset);
   if(!entry||sha!==entry.sha256)throw Error('Bundled fixture hash mismatch');
   allowed.set(JSON.stringify([tenant,dataset]),{sha,packet});
  }
 }
 for(const r of db.prepare('SELECT tenant_id,id,dataset,sha256,payload,fixture_only FROM source_uploads').all()){
  const a=allowed.get(JSON.stringify([r.tenant_id,r.dataset]));const o=approvedOCR.get(JSON.stringify([r.tenant_id,r.dataset]))?.find(o=>o.upload_id===r.id);if(!a||r.fixture_only!==1||!(r.sha256===a.sha||o&&r.id===o.upload_id&&r.sha256===o.sha)||digest(r.payload as Uint8Array)!==r.sha256)throw Error('Unapproved source in fixture storage');
 }
 for(const r of db.prepare('SELECT tenant_id,id,dataset,sha256 FROM source_files').all()){
  const a=allowed.get(JSON.stringify([r.tenant_id,r.dataset]));const o=approvedOCR.get(JSON.stringify([r.tenant_id,r.dataset]))?.find(o=>o.source_id===r.id);if(!a||!(r.sha256===a.sha||o&&r.id===o.source_id&&r.sha256===o.sha))throw Error('Unapproved source file in fixture storage');
 }
 for(const r of db.prepare('SELECT r.tenant_id,r.dataset,r.row_key,r.revision,r.body,r.source_row,r.source_id,s.sha256,s.dataset AS source_dataset FROM canonical_rows r JOIN source_files s ON r.tenant_id=s.tenant_id AND r.source_id=s.id').all()){
  const a=allowed.get(JSON.stringify([r.tenant_id,r.dataset])),dataset=String(r.dataset) as Dataset;
  const o=approvedOCR.get(JSON.stringify([r.tenant_id,r.dataset]))?.find(o=>o.source_id===r.source_id);if(!a||!(r.revision===1&&r.sha256===a.sha||o&&r.revision===o.revision&&r.sha256===o.sha)||r.source_dataset!==dataset)throw Error('Unapproved canonical evidence');
  const expected=o&&r.sha256===o.sha?o.row:a.packet.datasets[dataset][Number(r.source_row)-2]; // W04 promoted CSV logical row numbers
  const row=JSON.parse(String(r.body)) as Row;
  if(!expected||o&&r.source_row!==2||canonicalKey(dataset,row)!==r.row_key||Object.keys(SCHEMAS[dataset]).some(k=>row[k]!==expected[k]))throw Error('Canonical fixture differs from bundled source');
 }
}
export function openFixtureDatabase(dir:string){
 const root=folder(dir),path=join(root,'portal.sqlite');let legacy=false;
 if(existsSync(path)){
  secure(path,false);
  // Do not migrate or write to an unrecognized existing database.
  const check=new DatabaseSync(path,{readOnly:true});try{validateFixtureStorage(check);legacy=Number(check.prepare('PRAGMA user_version').get()?.user_version)<10}finally{check.close()}
 }else freshFile(path);
 const db=openLocal(path);try{
  if(!db.prepare('SELECT 1 FROM tenants LIMIT 1').get()){
   // An empty store must not contain residual data from another fixture instance.
   if(db.prepare('SELECT 1 FROM portal_fixture_instance').get()||db.prepare('SELECT 1 FROM users LIMIT 1').get())throw Error('Invalid empty fixture storage');
  }else{validateFixtureStorage(db,false);if(legacy){for(const p of db.prepare('SELECT p.tenant_id,p.published_by FROM portal_publications p WHERE id=(SELECT max(id) FROM portal_publications WHERE tenant_id=p.tenant_id)').all())syncExceptionPublication(db,String(p.tenant_id),String(p.published_by));validateExceptionStorage(db)}}
  return db;
 }catch(e){db.close();throw e;}
}
export async function backupFixtureDatabase(db:DatabaseSync,dir:string){
 validateFixtureStorage(db);const root=folder(dir),file=join(root,'backup.sqlite'),manifest=join(root,'backup.sha256');
 if(existsSync(file)||existsSync(manifest))throw Error('Backup destination already exists');
 freshFile(file);
 try{await backup(db,file);chmodSync(file,0o600);const restored=openLocal(file);try{validateFixtureStorage(restored)}finally{restored.close()}
  const sha=digest(readFileSync(file));writeFileSync(manifest,sha+'\n',{flag:'wx',mode:0o600});return sha;
 }catch(e){unlinkSync(file);throw e;}
}
export function restoreFixtureDatabase(backupDir:string,targetDir:string){
 const source=folder(backupDir),file=join(source,'backup.sqlite'),manifest=join(source,'backup.sha256');secure(file,false);secure(manifest,false);
 const sha=readFileSync(manifest,'utf8').trim();if(!/^[a-f0-9]{64}$/.test(sha)||digest(readFileSync(file))!==sha)throw Error('Backup digest mismatch');
 // Validate a temporary local restore target; never overwrite the current store.
 const target=folder(targetDir),out=join(target,'portal.sqlite');
 copyFileSync(file,out,constants.COPYFILE_EXCL);chmodSync(out,0o600);
 try{const restored=openFixtureDatabase(target);try{validateFixtureStorage(restored)}finally{restored.close()}return sha}catch(e){unlinkSync(out);throw e;}
}
