// W16 fixture image OCR and explicit review. Real uploads remain disabled.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {SCHEMAS,validateRow,type Row} from './contract.ts';
import {parseCsv,LIMITS} from './csv.ts';
import {mappingIssues,type MappingSpec} from './mapping.ts';

export const OCR_THRESHOLD=85;
export const OCR_DATASETS=['invoices','receipts','customs'] as const;
type Dataset=typeof OCR_DATASETS[number];
type Tenant='TENANT-DEMO-A'|'TENANT-DEMO-B';
type Fixture='exception'|'clean';
type Format='png'|'pdf';
type Box=[number,number,number,number];
type Word={text:string,confidence:number,bbox:Box};
type Source={fixture_only:true,tenant:Tenant,dataset:Dataset,format:Format,bytes:Buffer};
type Field={field:string,label:string,text:string,confidence:number|null,region:Box,words:Word[],label_words:Word[],state:'missing_evidence'|'low_confidence'|'awaiting_review'};
type Receipt={fixture_only:true,tenant:Tenant,dataset:Dataset,format:Format,parser:string,engine:string,original_sha:string,image_sha:string,width:number,height:number,page:1,threshold:number,fields:Field[]};
type ReviewDecision={field:string,value:string,verified_against_image:true,reason:string};
export type ScanPreview={source:Source,receipt:Receipt,review_digest:string};
const LABELS:Record<Dataset,string[]>={
 invoices:['INVOICE ID','LINE ID','PO ID','PO LINE ID','SKU','UOM','INVOICE QUANTITY','CURRENCY','UNIT CAD','LINE CAD'],
 receipts:['RECEIPT ID','SHIPMENT ID','SKU','UOM','RECEIVED QUANTITY','DAMAGED QUANTITY','ACCEPTED QUANTITY','SIGNED POD'],
 customs:['CAD ID','CAD VERSION','SHIPMENT ID','ACCOUNT REF','DECLARED QUANTITY','DECLARED CAD','DUTY CAD','TAX CAD','CURRENCY','ORIGIN EVIDENCE','ORIGIN COUNTRY']
};
const VERSION='fixture-ocr-v1',hash=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex');
const fail=(code:string):never=>{throw Error(code)};
const workerPath=fileURLToPath(new URL('./ocr-worker.py',import.meta.url));
const local=()=>{if(process.env.NODE_ENV==='production')fail('PRODUCTION_OCR_DISABLED')};
const supported=(d:unknown):d is Dataset=>typeof d==='string'&&(OCR_DATASETS as readonly string[]).includes(d);
const formatFor=(dataset:Dataset):Format=>dataset==='receipts'?'png':'pdf';
const q=(s:string)=>'"'+s.replaceAll('"','""')+'"';
export function liveOCRAdmission(){return {allowed:false,mode:'fixture_only',reasons:['actual customer scan and layout qualification absent','human review authority and workflow not deployed','isolated malicious-document parser and malware/CDR controls unqualified']}}
function worker(dataset:Dataset,format:Format,op:'generate'|'extract'|'preview',payload:Record<string,unknown>){
 local();const p=spawnSync('python3',['-I',workerPath],{input:JSON.stringify({fixture_only:true,dataset,format,op,...payload}),timeout:25000,maxBuffer:2097152,encoding:'utf8',env:{PATH:process.env.PATH??'',LANG:'C.UTF-8',OMP_THREAD_LIMIT:'1'}});
 if(p.error)fail('OCR_WORKER_UNAVAILABLE');let j;try{j=JSON.parse(p.stdout)}catch{fail('OCR_WORKER_FAILED')}
 if(p.status!==0||j.ok!==true)fail(typeof j.code==='string'&&/^[A-Z][A-Z_0-9]{2,79}$/.test(j.code)?j.code:'OCR_PARSER_REJECTED');return j;
}
function valuesForFixture(name:Fixture,dataset:Dataset,version=1){
 local();if(!['exception','clean'].includes(name)||!supported(dataset))fail('UNKNOWN_SCAN_FIXTURE');
 const tenant=name==='exception'?'TENANT-DEMO-A':'TENANT-DEMO-B',dir=new URL('../fixtures/'+name+'/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8')),bytes=readFileSync(new URL(dataset+'.csv',dir)),m=manifest.files.find(f=>f.dataset===dataset);
 if(manifest.fixture_only!==true||manifest.tenant_id!==tenant||!m||m.sha256!==hash(bytes))fail('FIXTURE_HASH_MISMATCH');
 const p=parseCsv(bytes),fields=Object.keys(SCHEMAS[dataset]);
 if(JSON.stringify(p.headers)!==JSON.stringify(fields)||p.rows.length!==1)fail('FIXTURE_TEMPLATE');
 if(version!==1&&version!==2)fail('UNKNOWN_SCAN_VERSION');
 // Fixed W19 amendments: same invoice / receipt identity, new declaration business version.
 const changed:Record<Dataset,Record<string,string>>=name==='exception'?{
  invoices:{invoiced_qty:'980',line_minor:'1960000'},
  receipts:{received_qty:'980',damaged_qty:'15',accepted_qty:'965',signed_pod:'present'},
  customs:{cad_version:'2',origin_evidence:'present'}
 }:{
  invoices:{invoiced_qty:'505',line_minor:'1515000'},
  receipts:{received_qty:'499',damaged_qty:'1',accepted_qty:'498',signed_pod:'missing'},
  customs:{cad_version:'2',origin_evidence:'missing'}
 };
 const cells=p.rows[0].map((v,i)=>version===2?(changed[dataset][fields[i]]??v):v);
 const values=cells.map((v,i)=>{if(!fields[i].endsWith('_minor'))return v;if(!/^\d+$/.test(v))fail('FIXTURE_MONEY');const n=BigInt(v);return (n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0')});
 return {tenant,fields,values};
}
export function makeFixtureScan(name:Fixture,dataset:Dataset,blankField?:string,version=1):Source{
 const f=valuesForFixture(name,dataset,version),format=formatFor(dataset);
 if(blankField!==undefined){const i=f.fields.indexOf(blankField);if(i<0)fail('UNKNOWN_DEFECT_FIELD');f.values[i]=''}
 const response=worker(dataset,format,'generate',{values:f.values});
 return {fixture_only:true,tenant:f.tenant as Tenant,dataset,format,bytes:Buffer.from(response.base64,'base64')};
}
function sourceOk(s:Source){
 local();if(!s||s.fixture_only!==true||!['TENANT-DEMO-A','TENANT-DEMO-B'].includes(s.tenant)||!supported(s.dataset)||s.format!==formatFor(s.dataset)||!Buffer.isBuffer(s.bytes)||s.bytes.length<1||s.bytes.length>LIMITS.bytes)fail('OCR_SOURCE_SCOPE_DENIED');
}
const shaOK=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function within(box:unknown,area:Box):box is Box{
 if(!Array.isArray(box)||box.length!==4||!box.every(Number.isInteger))return false;
 const [x,y,w,h]=box,[l,t,aw,ah]=area;return x>=l&&y>=t&&w>0&&h>0&&x+w<=l+aw&&y+h<=t+ah;
}
function wordsValid(ws:unknown,area:Box):ws is Word[]{
 return Array.isArray(ws)&&ws.length<=40&&ws.every(w=>w&&typeof w.text==='string'&&w.text.length>0&&w.text.length<=128&&!/[\x00-\x1f\x7f]/.test(w.text)&&Number.isFinite(w.confidence)&&w.confidence>=0&&w.confidence<=100&&within(w.bbox,area));
}
export const classifyOCR=(text:string,conf:number|null)=>!text||conf===null?'missing_evidence':conf<OCR_THRESHOLD?'low_confidence':'awaiting_review';
const reviewHash=(r:Receipt)=>hash(JSON.stringify(r));
export function prepareScan(source:Source):ScanPreview{
 sourceOk(source);const parsed=worker(source.dataset,source.format,'extract',{base64:source.bytes.toString('base64')}),keys=Object.keys(SCHEMAS[source.dataset]),labels=LABELS[source.dataset];
 if(typeof parsed.engine!=='string'||!/^tesseract [0-9][A-Za-z0-9.\-+ ]{0,80}$/.test(parsed.engine)||!shaOK(parsed.image_sha)||parsed.width!==1600||parsed.height!==1400||!Array.isArray(parsed.fields)||parsed.fields.length!==keys.length)fail('INVALID_OCR_RESPONSE');
 const fields:Field[]=parsed.fields.map((f,i)=>{
  const region:Box=[780,210+i*95,800,85],labelRegion:Box=[0,210+i*95,770,85];
  if(f.label!==labels[i]||JSON.stringify(f.region)!==JSON.stringify(region)||!wordsValid(f.label_words,labelRegion)||f.label_words.map(w=>w.text).join(' ')!==labels[i]||!wordsValid(f.words,region))fail('OCR_EVIDENCE_MISMATCH');
  const text=f.words.map(w=>w.text).join(' '),confidence=f.words.length?Math.min(...f.words.map(w=>w.confidence)):null;
  if(text!==f.text||confidence!==f.confidence)fail('OCR_EVIDENCE_MISMATCH');
  return {field:keys[i],label:f.label,text,confidence,region,words:f.words,label_words:f.label_words,state:classifyOCR(text,confidence)};
 });
 const receipt:Receipt={fixture_only:true,tenant:source.tenant,dataset:source.dataset,format:source.format,parser:VERSION,engine:parsed.engine,original_sha:hash(source.bytes),image_sha:parsed.image_sha,width:1600,height:1400,page:1,threshold:OCR_THRESHOLD,fields};
 return {source:{...source,bytes:Buffer.from(source.bytes)},receipt,review_digest:reviewHash(receipt)};
}
// Render only the exact normalized raster that produced the checked OCR receipt.
export function getScanImage(p:ScanPreview):Buffer{
 sourceOk(p.source);const r=p.receipt;
 if(r.tenant!==p.source.tenant||r.dataset!==p.source.dataset||r.format!==p.source.format||r.original_sha!==hash(p.source.bytes)||reviewHash(r)!==p.review_digest)fail('OCR_IMAGE_SCOPE_OR_DIGEST');
 const j=worker(r.dataset,r.format,'preview',{base64:p.source.bytes.toString('base64')}),bytes=Buffer.from(j.base64,'base64');
 if(bytes.length>LIMITS.bytes||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||j.width!==r.width||j.height!==r.height||j.image_sha!==r.image_sha||hash(bytes)!==r.image_sha)fail('OCR_IMAGE_DIGEST_MISMATCH');
 return bytes;
}
function convert(dataset:Dataset,decisions:ReviewDecision[]){
 const row:Row={},keys=Object.keys(SCHEMAS[dataset]);
 for(const [i,k] of keys.entries()){
  const v=decisions[i].value,kind=(SCHEMAS[dataset] as Record<string,string>)[k];
  if(kind==='money'){
   if(!/^(0|[1-9]\d*)\.\d{2}$/.test(v))fail('OCR_INVALID_DECIMAL');
   const n=BigInt(v.replace('.',''));if(n>BigInt(Number.MAX_SAFE_INTEGER))fail('OCR_MONEY_RANGE');row[k]=Number(n);
  }else if(kind==='qty'){
   if(!/^(0|[1-9]\d*)$/.test(v)||BigInt(v)>BigInt(Number.MAX_SAFE_INTEGER))fail('OCR_INVALID_QUANTITY');row[k]=Number(v);
  }else row[k]=v;
 }
 if(row.currency!==undefined&&row.currency!=='CAD'||validateRow(dataset,row).length)fail('OCR_REVIEWED_ROW_INVALID');
 return row;
}
// Explicit all-field review. An absent OCR field cannot be invented by a reviewer here:
// request a legible replacement or a separately qualified alternate evidence workflow.
// The verifier is a fictional tenant owner in this isolated rehearsal, not a real human identity.
export function approveScan(p:ScanPreview,reviewDigest:string,tenant:Tenant,reviewer:string,decisions:ReviewDecision[]){
 sourceOk(p.source);const r=p.receipt,expected=tenant==='TENANT-DEMO-A'?'ALICE':tenant==='TENANT-DEMO-B'?'BOB':'';
 if(!expected||reviewer!==expected||tenant!==p.source.tenant||r.tenant!==tenant||r.dataset!==p.source.dataset||r.format!==p.source.format||r.original_sha!==hash(p.source.bytes)||reviewDigest!==p.review_digest||reviewDigest!==reviewHash(r))fail('OCR_REVIEW_SCOPE_OR_DIGEST');
 const fresh=prepareScan(p.source);if(fresh.review_digest!==reviewDigest)fail('OCR_RECHECK_MISMATCH');
 if(!Array.isArray(decisions)||decisions.length!==r.fields.length||new Set(decisions.map(d=>d?.field)).size!==r.fields.length)fail('OCR_ALL_FIELDS_REVIEW_REQUIRED');
 const ordered:ReviewDecision[]=r.fields.map(f=>{
  if(f.state==='missing_evidence')fail('OCR_MISSING_SOURCE_RESCAN_REQUIRED');
  const d=decisions.find(x=>x?.field===f.field);
  if(!d||d.verified_against_image!==true||typeof d.value!=='string'||!d.value||d.value.length>128||d.value!==d.value.trim()||/[\x00-\x1f\x7f]/.test(d.value)||typeof d.reason!=='string'||d.reason.length>250||/[\x00-\x1f\x7f]/.test(d.reason))fail('OCR_ALL_FIELDS_REVIEW_REQUIRED');
  if((f.state==='low_confidence'||f.text!==d.value)&&d.reason.trim().length<8)fail('OCR_CORRECTION_REASON_REQUIRED');
  return {field:d.field,value:d.value,verified_against_image:true,reason:d.reason};
 });
 convert(r.dataset,ordered);
 const headers=r.fields.map(f=>f.label),derived=Buffer.from([headers.map(q).join(','),ordered.map(d=>q(d.value)).join(',')].join('\r\n')+'\r\n');
 if(parseCsv(derived).potentialFormulaCount)fail('OCR_FORMULA_REVIEW_REQUIRED');
 const mapping:MappingSpec={mapping_id:'OCR-'+r.dataset,expected_version:0,dataset:r.dataset,headers,fields:Object.fromEntries(r.fields.map(f=>[f.field,{header:f.label,transform:f.field.endsWith('_minor')?'major_to_minor_2':'strict'}])),ignored_headers:[]};
 if(mappingIssues(mapping).length)fail('INVALID_OCR_MAPPING');
 const approval={fixture_only:true,tenant,reviewer,original_sha:r.original_sha,image_sha:r.image_sha,review_digest:reviewDigest,derived_sha:hash(derived),mapping,decisions:ordered};
 return {derived,approval,approval_digest:hash(JSON.stringify(approval)),reviewed_row_count:1,correction_count:ordered.filter((d,i)=>d.value!==r.fields[i].text).length};
}
// QA DRIVER ONLY. Uses the independent known fixture values to mimic a visual review.
// Never use this method with customer docs or substitute it for a real reviewer.
export function fixtureReviewerDecisions(name:Fixture,p:ScanPreview,version=1):ReviewDecision[]{
 const f=valuesForFixture(name,p.source.dataset,version);if(f.tenant!==p.source.tenant)fail('FIXTURE_REVIEW_TENANT');
 return p.receipt.fields.map((field,i)=>({field:field.field,value:f.values[i],verified_against_image:true,reason:field.state==='low_confidence'||field.text!==f.values[i]?'Synthetic fixture oracle comparison; actual human verification not performed.':''}));
}

// W18 fixture-only admission check. It does not fill or confirm reviewer fields.
// Real customer values and genuinely revised business records remain disabled.
export function assertFixtureApproval(p:ScanPreview,a:ReturnType<typeof approveScan>,version=1){
 const name=p.source.tenant==='TENANT-DEMO-A'?'exception':'clean';
 const f=valuesForFixture(name,p.source.dataset,version);
 if(a.approval.tenant!==f.tenant||a.approval.review_digest!==p.review_digest||a.approval.decisions.length!==f.fields.length||a.approval.decisions.some((d,i)=>d.field!==f.fields[i]||d.value!==f.values[i]))fail('OCR_APPROVAL_NOT_BUNDLED_FIXTURE');
}

// Validate canonical evidence against the exact allowlisted fixture version, never arbitrary user data.
export function fixtureVersionRow(name:Fixture,dataset:Dataset,version=1):Row{const f=valuesForFixture(name,dataset,version);return convert(dataset,f.fields.map((field,i)=>({field,value:f.values[i],verified_against_image:true,reason:""})))}
