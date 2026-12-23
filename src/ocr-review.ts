// W17 isolated in-memory review queue, not a canonical import or production approval.
import {createHash} from 'node:crypto';
import {OCR_DATASETS,makeFixtureScan,prepareScan,getScanImage,approveScan,type ScanPreview} from './ocr-import.ts';
type Dataset=typeof OCR_DATASETS[number];
type Tenant=ScanPreview['source']['tenant'];
type Actor='PORTAL_ADMIN_A'|'PORTAL_ADMIN_B';
type Approval=ReturnType<typeof approveScan>;
type Decisions=Parameters<typeof approveScan>[4];
type Entry={preview:ScanPreview,image:Buffer,actor?:Actor,approval?:Approval,requestHash?:string,returnReason?:string};
const scope={ 'TENANT-DEMO-A':{fixture:'exception',actor:'PORTAL_ADMIN_A',reviewer:'ALICE'},'TENANT-DEMO-B':{fixture:'clean',actor:'PORTAL_ADMIN_B',reviewer:'BOB'}} as const;
export class OCRQueueError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status}}
const fail=(status:number,code:string):never=>{throw new OCRQueueError(status,code)};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const validDigest=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function createOCRReviewQueue(makeScan=makeFixtureScan){
 const entries=new Map<string,Entry>();
 const tenantScope=(tenant:Tenant)=>{if(!Object.hasOwn(scope,tenant))fail(403,'OCR_SCOPE_DENIED');return scope[tenant]};
 const key=(tenant:Tenant,dataset:unknown)=>{tenantScope(tenant);if(!OCR_DATASETS.includes(dataset as Dataset))fail(404,'OCR_DOCUMENT_NOT_FOUND');return tenant+':'+dataset};
 const admin=(tenant:Tenant,actor:string)=>{if(tenantScope(tenant).actor!==actor)fail(403,'OCR_SCOPE_DENIED');return actor as Actor};
 const lookup=(tenant:Tenant,dataset:unknown,digest?:unknown)=>{const e=entries.get(key(tenant,dataset));if(!e||digest!==undefined&&(!validDigest(digest)||e.preview.review_digest!==digest))return fail(404,'OCR_DOCUMENT_NOT_FOUND');return e};
 const state=(e?:Entry)=>!e?'waiting_to_extract':e.approval?'verified_sample':e.returnReason?'needs_replacement':'awaiting_review';
 const summary=(dataset:Dataset,e?:Entry)=>({dataset,status:state(e),field_count:e?.preview.receipt.fields.length??0});
 const detail=(e:Entry)=>({...summary(e.preview.source.dataset,e),receipt:e.preview.receipt,review_digest:e.preview.review_digest,...(e.approval?{approval:e.approval.approval,approval_digest:e.approval.approval_digest,correction_count:e.approval.correction_count,actor:e.actor}:{}),...(e.returnReason?{return_reason:e.returnReason,actor:e.actor}:{})});
 function queue(tenant:Tenant){tenantScope(tenant);return {fixture_only:true,documents:OCR_DATASETS.map(d=>summary(d,entries.get(key(tenant,d))))}}
 function prepare(tenant:Tenant,actor:string,dataset:unknown){
  admin(tenant,actor);const k=key(tenant,dataset);let e=entries.get(k);
  if(!e){const preview=prepareScan(makeScan(tenantScope(tenant).fixture,dataset as Dataset));if(preview.source.tenant!==tenant||preview.source.dataset!==dataset)fail(422,'OCR_SOURCE_SCOPE_DENIED');e={preview,image:getScanImage(preview)};entries.set(k,e)}
  return detail(e);
 }
 function document(tenant:Tenant,actor:string,dataset:unknown,digest:unknown){admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');return detail(lookup(tenant,dataset,digest))}
 function image(tenant:Tenant,actor:string,dataset:unknown,digest:unknown){admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');return Buffer.from(lookup(tenant,dataset,digest).image)}
 function verify(tenant:Tenant,actor:string,dataset:unknown,digest:unknown,decisions:unknown){
  const who=admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');const e=lookup(tenant,dataset,digest);
  if(!Array.isArray(decisions)||decisions.length!==e.preview.receipt.fields.length||decisions.some(d=>!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==4||!['field','value','reason','verified_against_image'].every(k=>Object.hasOwn(d,k))))fail(400,'OCR_ALL_FIELDS_REVIEW_REQUIRED');
  const ordered=e.preview.receipt.fields.map(f=>decisions.find(d=>d.field===f.field));
  if(ordered.some(d=>!d))fail(400,'OCR_ALL_FIELDS_REVIEW_REQUIRED');
  // Stable property order; same operation is replayable, different evidence is not.
  const normalized=ordered.map(d=>({field:d.field,value:d.value,verified_against_image:d.verified_against_image,reason:d.reason}));
  const requestHash=hash(JSON.stringify(normalized));
  if(e.approval){if(e.requestHash!==requestHash)fail(409,'OCR_REVIEW_ALREADY_FINAL');return {...detail(e),duplicate:true}}
  if(e.returnReason)fail(409,'OCR_REPLACEMENT_REQUIRED');
  let approval:Approval;
  try{approval=approveScan(e.preview,digest as string,tenant,tenantScope(tenant).reviewer,normalized as Decisions)}
  catch(err){const code=err instanceof Error?err.message:'';fail(422,/^OCR_[A-Z0-9_]+$/.test(code)?code:'OCR_REVIEW_FAILED')}
  e.approval=approval;e.actor=who;e.requestHash=requestHash;return {...detail(e),duplicate:false};
 }
 function requestReplacement(tenant:Tenant,actor:string,dataset:unknown,digest:unknown,reason:unknown){
  const who=admin(tenant,actor);if(!validDigest(digest))fail(404,'OCR_DOCUMENT_NOT_FOUND');const e=lookup(tenant,dataset,digest);
  if(typeof reason!=='string'||reason.trim().length<8||reason.length>250||/[\x00-\x1f\x7f]/.test(reason))fail(400,'OCR_REPLACEMENT_REASON_REQUIRED');
  if(e.approval)fail(409,'OCR_REVIEW_ALREADY_FINAL');
  if(e.returnReason){if(e.returnReason!==reason)fail(409,'OCR_REVIEW_ALREADY_FINAL');return {...detail(e),duplicate:true}}
  e.returnReason=reason;e.actor=who;return {...detail(e),duplicate:false};
 }
 return {queue,prepare,document,image,verify,requestReplacement};
}
