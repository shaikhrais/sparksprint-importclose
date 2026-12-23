// W17/W18 synthetic queue. Portal uses a durable SQLite journal; pure unit adapter may use memory.
import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {transaction} from './transaction.ts';
import {canonicalKey,type Row} from './contract.ts';
import {OCR_DATASETS,makeFixtureScan,prepareScan,getScanImage,approveScan,assertFixtureApproval,fixtureVersionRow,type ScanPreview} from './ocr-import.ts';
type Dataset=typeof OCR_DATASETS[number];
type Tenant=ScanPreview['source']['tenant'];
type Actor='PORTAL_ADMIN_A'|'PORTAL_ADMIN_B';
type Approval=ReturnType<typeof approveScan>;
type Decisions=Parameters<typeof approveScan>[4];
type Entry={preview:ScanPreview,image:Buffer,version:number,parent?:string,replacementReason?:string,actor?:Actor,approval?:Approval,requestHash?:string,returnReason?:string,imported?:{upload_id:string,batch_id:string}};
const scope={ 'TENANT-DEMO-A':{fixture:'exception',actor:'PORTAL_ADMIN_A',reviewer:'ALICE'},'TENANT-DEMO-B':{fixture:'clean',actor:'PORTAL_ADMIN_B',reviewer:'BOB'}} as const;
export class OCRQueueError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
const fail=(status:number,code:string):never=>{throw new OCRQueueError(status,code)};
const hash=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
const validDigest=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
// Decode the immutable journal and check hashes before any image, review or import is served.
function storedEntry(db:DatabaseSync,tenant:Tenant,dataset:Dataset,digest?:string):Entry|undefined{
 const versioned=Number(db.prepare('PRAGMA user_version').get()?.user_version)>=9;
 const d=digest?db.prepare('SELECT * FROM ocr_documents WHERE tenant_id=? AND dataset=? AND review_digest=?').get(tenant,dataset,digest):db.prepare('SELECT * FROM ocr_documents WHERE tenant_id=? AND dataset=?'+(versioned?' ORDER BY document_version DESC LIMIT 1':'')).get(tenant,dataset);
 if(!d)return undefined;
 const r=JSON.parse(String(d.receipt_json)),source={fixture_only:true as const,tenant,dataset,format:r.format,bytes:Buffer.from(d.original_bytes as Uint8Array)},image=Buffer.from(d.image_bytes as Uint8Array);
 const preview:ScanPreview={source,receipt:r,review_digest:String(d.review_digest)};
 if(!Object.hasOwn(scope,tenant)||r.tenant!==tenant||r.dataset!==dataset||r.fixture_only!==true||d.extracted_by!==scope[tenant].actor||
 hash(String(d.receipt_json))!==preview.review_digest||hash(source.bytes)!==r.original_sha||hash(image)!==r.image_sha||image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')fail(422,'OCR_STORED_EVIDENCE_MISMATCH');
 const version=Number(d.document_version??1);
 if(![1,2].includes(version))fail(422,'OCR_STORED_EVIDENCE_MISMATCH');
 const e:Entry={preview,image,version};
 if(version===2){
  const parent=db.prepare('SELECT d.review_digest,e.state FROM ocr_documents d JOIN ocr_review_events e ON e.tenant_id=d.tenant_id AND e.dataset=d.dataset AND e.review_digest=d.review_digest WHERE d.tenant_id=? AND d.dataset=? AND d.document_version=1').get(tenant,dataset);
  if(!parent||parent.review_digest!==d.parent_digest||typeof d.replacement_reason!=='string'||d.replacement_reason.trim().length<8||d.replacement_reason.length>250)fail(422,'OCR_STORED_PARENT_MISMATCH');
  e.parent=String(d.parent_digest);e.replacementReason=d.replacement_reason;
 }
 const row=db.prepare('SELECT * FROM ocr_review_events WHERE tenant_id=? AND dataset=? AND review_digest=?').get(tenant,dataset,preview.review_digest);
 if(row){
  if(row.review_digest!==preview.review_digest||row.actor_id!==scope[tenant].actor)fail(422,'OCR_STORED_REVIEW_MISMATCH');
  e.actor=row.actor_id as Actor;
  if(row.state==='needs_replacement')e.returnReason=String(row.reason);
  else if(row.state==='verified_sample'){
   const approval=JSON.parse(String(row.approval_json)),derived=Buffer.from(row.derived_bytes as Uint8Array);
   const approval_digest=String(row.approval_digest);
   if(hash(String(row.approval_json))!==approval_digest||hash(derived)!==approval.derived_sha||approval.tenant!==tenant||approval.reviewer!==scope[tenant].reviewer||approval.review_digest!==preview.review_digest||approval.original_sha!==r.original_sha||approval.image_sha!==r.image_sha||hash(JSON.stringify(approval.decisions))!==row.request_hash)fail(422,'OCR_STORED_REVIEW_MISMATCH');
   e.approval={approval,derived,approval_digest,reviewed_row_count:1,correction_count:approval.decisions.filter((x,i)=>x.value!==r.fields[i].text).length};
   assertFixtureApproval(preview,e.approval,e.version);e.requestHash=String(row.request_hash);
  }else fail(422,'OCR_STORED_REVIEW_MISMATCH');
 }
 const link=db.prepare('SELECT * FROM ocr_import_links WHERE tenant_id=? AND dataset=? AND review_digest=?').get(tenant,dataset,preview.review_digest);
 if(link){
  if(!e.approval||link.review_digest!==preview.review_digest||link.approval_digest!==e.approval.approval_digest||link.actor_id!==scope[tenant].actor)fail(422,'OCR_STORED_IMPORT_MISMATCH');
  const p=db.prepare('SELECT p.batch_id,p.source_id,u.dataset,u.sha256,u.payload,s.sha256 AS source_sha FROM promotion_uploads p JOIN source_uploads u ON u.tenant_id=p.tenant_id AND u.id=p.upload_id JOIN source_files s ON s.tenant_id=p.tenant_id AND s.id=p.source_id WHERE p.tenant_id=? AND p.upload_id=?').get(tenant,link.upload_id);
  if(!p||p.batch_id!==link.batch_id||p.dataset!==dataset||p.sha256!==e.approval.approval.derived_sha||p.source_sha!==p.sha256||!Buffer.from(p.payload as Uint8Array).equals(e.approval.derived))fail(422,'OCR_STORED_IMPORT_MISMATCH');
  e.imported={upload_id:String(link.upload_id),batch_id:String(link.batch_id)};
 }
 return e;
}
// Called on private store admission / backup. Recompute trusted original scan and actual OCR,
// not merely a user-provided "fixture" flag or a self-reported digest.
export type AllowedOCR={sha:string,upload_id:string,source_id:string,version:number,row:Row,revision:number};
export function validateOCRStorage(db:DatabaseSync,strict=true){
 const allowed=new Map<string,AllowedOCR[]>();
 const schema=Number(db.prepare('PRAGMA user_version').get()?.user_version);
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ocr_documents'").get()){if(schema>=8)fail(422,'OCR_MISSING_JOURNAL');return allowed;}
 const rows=db.prepare('SELECT tenant_id,dataset,review_digest FROM ocr_documents').all();if(rows.length>(schema>=9?12:6))fail(422,'OCR_STORAGE_LIMIT');
 for(const row of rows){
  const tenant=String(row.tenant_id) as Tenant,dataset=String(row.dataset) as Dataset;
  if(!Object.hasOwn(scope,tenant)||!OCR_DATASETS.includes(dataset))fail(422,'OCR_STORED_EVIDENCE_MISMATCH');
  const e=storedEntry(db,tenant,dataset,String(row.review_digest))!;
  if(strict){
   const sample=makeFixtureScan(scope[tenant].fixture,dataset,undefined,e.version);
   if(!sample.bytes.equals(e.preview.source.bytes)||sample.format!==e.preview.source.format||!getScanImage(e.preview).equals(e.image))fail(422,'OCR_STORED_EVIDENCE_MISMATCH');
   if(e.approval){
    const fresh=approveScan(e.preview,e.preview.review_digest,tenant,scope[tenant].reviewer,e.approval.approval.decisions);
    if(fresh.approval_digest!==e.approval.approval_digest||!fresh.derived.equals(e.approval.derived))fail(422,'OCR_STORED_REVIEW_MISMATCH');
   }else if(prepareScan(sample).review_digest!==e.preview.review_digest)fail(422,'OCR_STORED_EVIDENCE_MISMATCH');
  }
  if(e.imported&&e.approval){
   const pr=db.prepare('SELECT source_id FROM promotion_uploads WHERE tenant_id=? AND upload_id=?').get(tenant,e.imported.upload_id);
   const evidence=db.prepare('SELECT dataset,row_key,revision,disposition FROM promotion_rows WHERE tenant_id=? AND upload_id=?').all(tenant,e.imported.upload_id);
   const expected=fixtureVersionRow(scope[tenant].fixture,dataset,e.version),key=canonicalKey(dataset,expected),r=evidence[0];
   if(!pr||evidence.length!==1||r.dataset!==dataset||r.row_key!==key||r.revision!==(r.disposition==='revised'?2:1)||!['inserted','unchanged','revised'].includes(String(r.disposition))||e.version===1&&r.disposition==='revised'||e.version===2&&r.disposition==='unchanged'||dataset==='customs'&&r.disposition==='revised')fail(422,'OCR_STORED_IMPORT_MISMATCH');
   const canonical=db.prepare('SELECT body,source_id FROM canonical_rows WHERE tenant_id=? AND dataset=? AND row_key=? AND revision=?').get(tenant,dataset,key,r.revision);
   if(!canonical||JSON.stringify(JSON.parse(String(canonical.body)))!==JSON.stringify(expected)||r.disposition!=='unchanged'&&canonical.source_id!==pr.source_id)fail(422,'OCR_STORED_IMPORT_MISMATCH');
   if(e.version===2&&(!db.prepare('SELECT 1 FROM ocr_import_publications WHERE tenant_id=? AND batch_id=?').get(tenant,e.imported.batch_id)))fail(422,'OCR_MISSING_REVISION_PUBLICATION');
   const k=JSON.stringify([tenant,dataset]),list=allowed.get(k)??[];
   list.push({sha:e.approval.approval.derived_sha,upload_id:e.imported.upload_id,source_id:String(pr.source_id),version:e.version,row:expected,revision:Number(r.revision)});allowed.set(k,list);
  }
 }
 for(const tenant of Object.keys(scope)){
  const links=db.prepare('SELECT dataset,batch_id FROM ocr_import_links WHERE tenant_id=?').all(tenant);
  if(links.length&&(new Set(links.map(l=>l.dataset)).size!==3||links.length>(schema>=9?6:3)))fail(422,'OCR_INCOMPLETE_IMPORT');
  if(schema>=9){
   const pubs=db.prepare('SELECT * FROM ocr_import_publications WHERE tenant_id=?').all(tenant);
   for(const p of pubs){if(!links.some(l=>l.batch_id===p.batch_id)||!db.prepare('SELECT 1 FROM portal_publications WHERE id=? AND tenant_id=?').get(p.publication_id,tenant)||p.prior_publication_id!==null&&!db.prepare('SELECT 1 FROM portal_publications WHERE id=? AND tenant_id=? AND id<=?').get(p.prior_publication_id,tenant,p.publication_id))fail(422,'OCR_STORED_PUBLICATION_MISMATCH')}
  }
 }
 return allowed;
}
export function createOCRReviewQueue(makeScan=makeFixtureScan,db?:DatabaseSync){
 const entries=new Map<string,Entry>();
 const tenantScope=(tenant:Tenant)=>{if(!Object.hasOwn(scope,tenant))fail(403,'OCR_SCOPE_DENIED');return scope[tenant]};
 const key=(tenant:Tenant,dataset:unknown)=>{tenantScope(tenant);if(!OCR_DATASETS.includes(dataset as Dataset))fail(404,'OCR_DOCUMENT_NOT_FOUND');return tenant+':'+dataset};
 const admin=(tenant:Tenant,actor:string)=>{if(tenantScope(tenant).actor!==actor)fail(403,'OCR_SCOPE_DENIED');return actor as Actor};
 const read=(tenant:Tenant,dataset:unknown,digest?:string)=>{const k=key(tenant,dataset);return db?storedEntry(db,tenant,dataset as Dataset,digest):entries.get(k)};
 const lookup=(tenant:Tenant,dataset:unknown,digest?:unknown)=>{const e=read(tenant,dataset,typeof digest==='string'?digest:undefined);if(!e||digest!==undefined&&(!validDigest(digest)||e.preview.review_digest!==digest))return fail(404,'OCR_DOCUMENT_NOT_FOUND');return e};
 const state=(e?:Entry)=>!e?'waiting_to_extract':e.imported?'imported_sample':e.approval?'verified_sample':e.returnReason?'needs_replacement':'awaiting_review';
 const summary=(dataset:Dataset,e?:Entry)=>({dataset,status:state(e),field_count:e?.preview.receipt.fields.length??0,...(e?.version===2?{document_version:2}:{})});
 const detail=(e:Entry)=>({...summary(e.preview.source.dataset,e),receipt:e.preview.receipt,review_digest:e.preview.review_digest,document_version:e.version,...(e.parent?{parent_digest:e.parent,replacement_reason:e.replacementReason}:{}),...(e.approval?{approval:e.approval.approval,approval_digest:e.approval.approval_digest,correction_count:e.approval.correction_count,actor:e.actor}:{}),...(e.returnReason?{return_reason:e.returnReason,actor:e.actor}:{}),...(e.imported?{imported:e.imported}:{})});
 function queue(tenant:Tenant){tenantScope(tenant);return {fixture_only:true,documents:OCR_DATASETS.map(d=>summary(d,read(tenant,d)))}}
 function prepare(tenant:Tenant,actor:string,dataset:unknown){
  admin(tenant,actor);const k=key(tenant,dataset);let e=read(tenant,dataset);
  if(!e){const preview=prepareScan(makeScan(tenantScope(tenant).fixture,dataset as Dataset));if(preview.source.tenant!==tenant||preview.source.dataset!==dataset)fail(422,'OCR_SOURCE_SCOPE_DENIED');e={preview,image:getScanImage(preview),version:1};if(db){const doc=e;transaction(db,()=>{db.prepare('INSERT INTO ocr_documents(tenant_id,dataset,review_digest,original_bytes,image_bytes,receipt_json,extracted_by,created_ms) VALUES(?,?,?,?,?,?,?,?)').run(tenant,dataset,preview.review_digest,preview.source.bytes,doc.image,JSON.stringify(preview.receipt),actor,Date.now());db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,actor,'fixture_ocr_extracted',preview.review_digest)})}else entries.set(k,e)}
  return detail(e);
 }
 function document(tenant:Tenant,actor:string,dataset:unknown,digest:unknown){admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');return detail(lookup(tenant,dataset,digest))}
 function image(tenant:Tenant,actor:string,dataset:unknown,digest:unknown){admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');return Buffer.from(lookup(tenant,dataset,digest).image)}
 function verify(tenant:Tenant,actor:string,dataset:unknown,digest:unknown,decisions:unknown){
  const who=admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');const e=lookup(tenant,dataset,digest);if(read(tenant,dataset)?.preview.review_digest!==digest)fail(409,'OCR_STALE_DOCUMENT_VERSION');
  if(!Array.isArray(decisions)||decisions.length!==e.preview.receipt.fields.length||decisions.some(d=>!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==4||!['field','value','reason','verified_against_image'].every(k=>Object.hasOwn(d,k))))fail(400,'OCR_ALL_FIELDS_REVIEW_REQUIRED');
  const ordered=e.preview.receipt.fields.map(f=>decisions.find(d=>d.field===f.field));
  if(ordered.some(d=>!d))fail(400,'OCR_ALL_FIELDS_REVIEW_REQUIRED');
  // Stable property order; same operation is replayable, different evidence is not.
  const normalized=ordered.map(d=>({field:d.field,value:d.value,verified_against_image:d.verified_against_image,reason:d.reason}));
  const requestHash=hash(JSON.stringify(normalized));
  if(e.approval){if(e.requestHash!==requestHash)fail(409,'OCR_REVIEW_ALREADY_FINAL');return {...detail(e),duplicate:true}}
  if(e.returnReason)fail(409,'OCR_REPLACEMENT_REQUIRED');
  let approval:Approval;
  try{approval=approveScan(e.preview,digest as string,tenant,tenantScope(tenant).reviewer,normalized as Decisions);if(db)assertFixtureApproval(e.preview,approval,e.version)}
  catch(err){const code=err instanceof Error?err.message:'';fail(422,/^OCR_[A-Z0-9_]+$/.test(code)?code:'OCR_REVIEW_FAILED')}
  if(db)transaction(db,()=>{db.prepare("INSERT INTO ocr_review_events(tenant_id,dataset,review_digest,actor_id,created_ms,state,request_hash,approval_json,approval_digest,derived_bytes) VALUES(?,?,?,?,?,'verified_sample',?,?,?,?)").run(tenant,dataset,digest,who,Date.now(),requestHash,JSON.stringify(approval.approval),approval.approval_digest,approval.derived);db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,who,'fixture_ocr_reviewed',approval.approval_digest)});
  e.approval=approval;e.actor=who;e.requestHash=requestHash;return {...detail(e),duplicate:false};
 }
 function requestReplacement(tenant:Tenant,actor:string,dataset:unknown,digest:unknown,reason:unknown){
  const who=admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');const e=lookup(tenant,dataset,digest);if(read(tenant,dataset)?.preview.review_digest!==digest)fail(409,'OCR_STALE_DOCUMENT_VERSION');
  if(typeof reason!=='string'||reason.trim().length<8||reason.length>250||/[\x00-\x1f\x7f]/.test(reason))fail(400,'OCR_REPLACEMENT_REASON_REQUIRED');
  if(e.approval)fail(409,'OCR_REVIEW_ALREADY_FINAL');
  if(e.returnReason){if(e.returnReason!==reason)fail(409,'OCR_REVIEW_ALREADY_FINAL');return {...detail(e),duplicate:true}}
  if(db)transaction(db,()=>{db.prepare("INSERT INTO ocr_review_events(tenant_id,dataset,review_digest,actor_id,created_ms,state,reason) VALUES(?,?,?,?,?,'needs_replacement',?)").run(tenant,dataset,digest,who,Date.now(),reason);db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,who,'fixture_ocr_replacement',String(digest))});
  e.returnReason=reason;e.actor=who;return {...detail(e),duplicate:false};
 }
 function replace(tenant:Tenant,actor:string,dataset:unknown,digest:unknown,reason:unknown){
  admin(tenant,actor);if(!db)fail(409,'OCR_DURABLE_QUEUE_REQUIRED');if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');
  const base=lookup(tenant,dataset,digest),current=read(tenant,dataset)!;
  if(typeof reason!=='string'||reason.trim().length<8||reason.length>250||/[\x00-\x1f\x7f]/.test(reason))fail(400,'OCR_REPLACEMENT_REASON_REQUIRED');
  if(current.version===2){if(current.parent===digest&&current.replacementReason===reason)return {...detail(current),duplicate:true};fail(409,'OCR_REPLACEMENT_VERSION_LIMIT')}
  if(base.version!==1||!base.approval&&!base.returnReason)fail(409,'OCR_FINALIZE_CURRENT_DOCUMENT_FIRST');
  const preview=prepareScan(makeFixtureScan(tenantScope(tenant).fixture,dataset as Dataset,undefined,2)),image=getScanImage(preview);
  if(preview.review_digest===base.preview.review_digest||preview.source.tenant!==tenant)fail(422,'OCR_REPLACEMENT_SOURCE_MISMATCH');
  transaction(db,()=>{db.prepare('INSERT INTO ocr_documents(tenant_id,dataset,review_digest,original_bytes,image_bytes,receipt_json,extracted_by,created_ms,document_version,parent_digest,replacement_reason) VALUES(?,?,?,?,?,?,?,?,2,?,?)').run(tenant,dataset,preview.review_digest,preview.source.bytes,image,JSON.stringify(preview.receipt),actor,Date.now(),digest,reason);db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,actor,'fixture_ocr_replaced',preview.review_digest)});
  return {...detail({preview,image,version:2,parent:String(digest),replacementReason:reason}),duplicate:false};
 }
 function history(tenant:Tenant,actor:string,dataset:unknown){
  admin(tenant,actor);key(tenant,dataset);const docs=db?db.prepare('SELECT review_digest FROM ocr_documents WHERE tenant_id=? AND dataset=? ORDER BY document_version DESC').all(tenant,dataset):[];
  return {documents:docs.map(d=>{const e=lookup(tenant,dataset,d.review_digest);return {document_version:e.version,review_digest:e.preview.review_digest,status:state(e),original_sha:e.preview.receipt.original_sha,...(e.parent?{parent_digest:e.parent}:{})}})};
 }
 function approvedSet(tenant:Tenant,actor:string){
  admin(tenant,actor);const set=OCR_DATASETS.map(d=>read(tenant,d));
  if(set.some(e=>!e?.approval||e.returnReason))fail(409,'VERIFY_ALL_THREE_SAMPLE_SCANS_FIRST');
  return set.map(e=>{assertFixtureApproval(e!.preview,e!.approval!,e!.version);return {dataset:e!.preview.source.dataset,review_digest:e!.preview.review_digest,approval:e!.approval!,version:e!.version,imported:e!.imported}});
 }
 return {queue,prepare,document,image,verify,requestReplacement,replace,history,approvedSet};
}
