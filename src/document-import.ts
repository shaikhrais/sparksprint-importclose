// W15 controlled local sample format adapters; never accept actual customer files here.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {SCHEMAS, type Dataset} from './contract.ts';
import {parseCsv,LIMITS} from './csv.ts';
import {mappingIssues,type MappingSpec} from './mapping.ts';
type Format='csv'|'xlsx'|'pdf';
type Fixture='exception'|'clean';
type Tenant='TENANT-DEMO-A'|'TENANT-DEMO-B';
type Location={row?:number,sheet?:string,page?:number,text_line?:number,logical_record?:number};
type Source={fixture_only:true,tenant:Tenant,dataset:Dataset,format:Format,bytes:Buffer};
const VERSION='fixture-extractor-v1',hash=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex');
const fail=(code:string):never=>{throw Error(code)};
const q=(s:string)=>'"'+s.replaceAll('"','""')+'"';
const csv=(table:string[][])=>Buffer.from(table.map(r=>r.map(q).join(',')).join('\r\n')+'\r\n');
const workerPath=fileURLToPath(new URL('./document-worker.py',import.meta.url));
function localOnly(){if(process.env.NODE_ENV==='production')fail('PRODUCTION_EXTRACTION_DISABLED')}
export function liveExtractionAdmission(){return {allowed:false,mode:'fixture_only',reasons:['approved real source formats and transfer authority absent','isolated parser sandbox and malware/CDR controls not qualified','real OCR and actual human source-control review not qualified']}}
function worker(format:Exclude<Format,'csv'>,op:'generate'|'extract',payload:Record<string,unknown>){
 localOnly();
 const result=spawnSync('python3',['-I',workerPath],{input:JSON.stringify({fixture_only:true,format,op,...payload}),encoding:'utf8',timeout:15000,maxBuffer:2097152,env:{PATH:process.env.PATH??'',LANG:'C.UTF-8'}});
 if(result.error)fail('LOCAL_PARSER_UNAVAILABLE');
 let j;try{j=JSON.parse(result.stdout)}catch{fail('LOCAL_PARSER_FAILED')}
 if(result.status!==0||j.ok!==true)fail(typeof j.code==='string'&&/^[A-Z][A-Z_0-9]{2,79}$/.test(j.code)?j.code:'PARSER_REJECTED');return j;
}
const vendorFormat=(d:Dataset):Format=>d==='invoices'?'pdf':['purchase_orders','receipts'].includes(d)?'xlsx':'csv';
function template(dataset:Dataset,format:Format){
 const fields=Object.keys(SCHEMAS[dataset]),names=fields.map(f=>format==='csv'?f:f.replace(/_minor$/,'_CAD').split('_').map(x=>x.toUpperCase()==='CAD'?'CAD':x.charAt(0).toUpperCase()+x.slice(1)).join(' '));
 const major=new Set(format==='csv'?[]:fields.filter(f=>['unit_minor','line_minor'].includes(f)));
 return {fields,names,major};
}
function fixtureAmount(v:string){if(!/^\d+$/.test(v))fail('FIXTURE_MONEY');const n=BigInt(v);return (n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0')}
export function makeFixtureDocument(name:Fixture,dataset:Dataset):Source{
 localOnly();if(!['exception','clean'].includes(name)||!Object.hasOwn(SCHEMAS,dataset))fail('UNKNOWN_FIXTURE');
 const dir=new URL('../fixtures/'+name+'/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8')),m=manifest.files.find(f=>f.dataset===dataset),bytes=readFileSync(new URL(dataset+'.csv',dir));
 const tenant=name==='exception'?'TENANT-DEMO-A':'TENANT-DEMO-B';if(manifest.fixture_only!==true||manifest.tenant_id!==tenant||!m||m.sha256!==hash(bytes))fail('FIXTURE_HASH_MISMATCH');
 const format=vendorFormat(dataset);if(format==='csv')return {fixture_only:true,tenant,dataset,format,bytes};
 const p=parseCsv(bytes),t=template(dataset,format);
 if(JSON.stringify(p.headers)!==JSON.stringify(t.fields))fail('FIXTURE_HEADER_MISMATCH');
 const table=[t.names,...p.rows.map(r=>r.map((v,i)=>t.major.has(t.fields[i])?fixtureAmount(v):v))];
 const data=worker(format,'generate',{table});
 return {fixture_only:true,tenant,dataset,format,bytes:Buffer.from(data.base64,'base64')};
}
function validateSource(s:Source){
 localOnly();if(!s||s.fixture_only!==true||!['TENANT-DEMO-A','TENANT-DEMO-B'].includes(s.tenant)||!Object.hasOwn(SCHEMAS,s.dataset)||s.format!==vendorFormat(s.dataset)||!Buffer.isBuffer(s.bytes)||s.bytes.length<1||s.bytes.length>LIMITS.bytes)fail('SOURCE_SCOPE_OR_FORMAT_DENIED');
}
type Receipt={fixture_only:true,tenant:Tenant,dataset:Dataset,format:Format,parser:string,original_sha:string,derived_sha:string,locations:Location[],mapping:MappingSpec,row_count:number};
const receiptHash=(r:Receipt)=>hash(JSON.stringify(r));
export type Extraction={source:Source,derived:Buffer,receipt:Receipt,review_digest:string};
export function prepareExtraction(source:Source):Extraction{
 validateSource(source);const t=template(source.dataset,source.format);let derived:Buffer,locations:Location[];
 if(source.format==='csv'){
  const p=parseCsv(source.bytes);derived=Buffer.from(source.bytes);locations=p.rows.map((_,i)=>({logical_record:i+2}));
 }else{
  const r=worker(source.format,'extract',{base64:source.bytes.toString('base64')});
  if(!Array.isArray(r.table)||!Array.isArray(r.locations)||r.table.length-1!==r.locations.length||r.table.some(row=>!Array.isArray(row)||row.some(v=>typeof v!=='string')))fail('INVALID_EXTRACTION_OUTPUT');
  derived=csv(r.table);locations=r.locations;
 }
 const p=parseCsv(derived);
 if(p.potentialFormulaCount!==0)fail('FORMULA_REVIEW_REQUIRED');
 if(JSON.stringify(p.headers)!==JSON.stringify(t.names)||locations.length!==p.rows.length)fail('TEMPLATE_MAPPING_REVIEW_REQUIRED');
 if(source.format==='xlsx'&&!locations.every((l,i)=>l.sheet==='Records'&&l.row===i+2)||source.format==='pdf'&&!locations.every((l,i)=>l.page===1&&l.text_line===i+3))fail('INVALID_SOURCE_LOCATION');
 const mapping:MappingSpec={mapping_id:'EXTRACT-'+source.dataset,expected_version:0,dataset:source.dataset,headers:p.headers,fields:Object.fromEntries(t.fields.map((f,i)=>[f,{header:t.names[i],transform:t.major.has(f)?'major_to_minor_2':'strict'}])),ignored_headers:[]};
 if(mappingIssues(mapping).length)fail('INVALID_TEMPLATE_MAPPING');
 const receipt:Receipt={fixture_only:true,tenant:source.tenant,dataset:source.dataset,format:source.format,parser:VERSION,original_sha:hash(source.bytes),derived_sha:hash(derived),locations,mapping,row_count:p.rows.length};
 return {source:{...source,bytes:Buffer.from(source.bytes)},derived,receipt,review_digest:receiptHash(receipt)};
}
// Rehearsal explicit review acknowledgement, not a real customer approval or production signature.
export function confirmExtraction(e:Extraction,reviewDigest:string,tenant:Tenant,reviewer:string){
 validateSource(e.source);
 const expectedReviewer=tenant==='TENANT-DEMO-A'?'ALICE':tenant==='TENANT-DEMO-B'?'BOB':'';
 if(!expectedReviewer||reviewer!==expectedReviewer||tenant!==e.receipt.tenant||tenant!==e.source.tenant||e.receipt.dataset!==e.source.dataset||e.receipt.format!==e.source.format||e.receipt.parser!==VERSION||reviewDigest!==e.review_digest||reviewDigest!==receiptHash(e.receipt)||e.receipt.original_sha!==hash(e.source.bytes)||e.receipt.derived_sha!==hash(e.derived)||mappingIssues(e.receipt.mapping).length)fail('EXTRACTION_REVIEW_MISMATCH');
 // Reparse original bytes rather than trusting a supplied derived file or mapping.
 const verified=prepareExtraction(e.source);if(verified.review_digest!==reviewDigest||!verified.derived.equals(e.derived))fail('EXTRACTION_RECHECK_MISMATCH');
 return {reviewer,review_digest:reviewDigest,approved_fixture_only:true};
}
