// Synthetic local W04. No real customer data or external APIs.
import type {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {SCHEMAS,VERSION,validateRow,validatePacket,validCell,canonicalKey,nullableField,type Dataset,type Row,type Cell,type RuleType,type Packet} from './contract.ts';
import {parseCsv} from './csv.ts';
type Response={status:number,body:Record<string,unknown>};
type Transform='strict'|'major_to_minor_2'|'upper'|'yes_no';
type Binding={header:string,transform:Transform};
export type MappingSpec={mapping_id:string,expected_version:number,dataset:Dataset,headers:string[],fields:Record<string,Binding>,ignored_headers:string[]};
type Mapping={mapping_id:string,version:number,dataset:Dataset,headers:string[],fields:Record<string,Binding>,ignored_headers:string[]};
export type Selection={upload_id:string,mapping_id:string,version:number,preview_hash:string};
type Preview={upload_id:string,dataset:Dataset,source_sha:string,mapping:Mapping,rows:{logical_row:number,body:Row,row_key:string}[],errors:{logical_row:number,field:string,code:string}[],preview_hash:string};
const response=(status:number,body:Record<string,unknown>):Response=>({status,body});
const sha=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
const tx=<T>(db:DatabaseSync,fn:()=>T):T=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
function membership(db:DatabaseSync,tenant:string,user:string,approve=false):boolean{
 const m=db.prepare('SELECT m.role FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1').get(tenant,user);
 return !!m&&(m.role==='customer_admin'||!approve&&m.role==='analyst');
}
const audit=(db:DatabaseSync,tenant:string,user:string,operation:string,id:string)=>db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(tenant,user,operation,id,'allowed');
const mappingId=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(v);
const headerValid=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=128&&v===v.trim()&&!/[\x00-\x1f\x7f]/.test(v)&&!/^[-+@=]/.test(v);
const validVersion=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1;
const obj=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function mappingIssues(spec:MappingSpec):string[]{
 if(!obj(spec)||!mappingId(spec.mapping_id)||!Number.isSafeInteger(spec.expected_version)||spec.expected_version<0||!Object.hasOwn(SCHEMAS,spec.dataset))return ['INVALID_MAPPING'];
 if(!Array.isArray(spec.headers)||spec.headers.length<1||spec.headers.length>80||spec.headers.some(h=>!headerValid(h))||new Set(spec.headers.map(h=>h.toLowerCase())).size!==spec.headers.length)return ['INVALID_HEADERS'];
 if(!obj(spec.fields)||!Array.isArray(spec.ignored_headers))return ['INVALID_FIELDS'];
 const contract=SCHEMAS[spec.dataset] as Record<string,RuleType>;
 const keys=Object.keys(contract),actual=Object.keys(spec.fields);
 if(keys.length!==actual.length||actual.some(k=>!Object.hasOwn(contract,k)))return ['FIELD_COVERAGE'];
 const used=new Set<string>();const errors:string[]=[];
 for(const key of keys){
 const b=spec.fields[key];
 if(!obj(b)||Object.keys(b).sort().join(',')!=='header,transform'||!spec.headers.includes(b.header)||used.has(b.header)){errors.push('INVALID_BINDING:'+key);continue}
 used.add(b.header);const kind=contract[key];
 if(!['strict','major_to_minor_2','upper','yes_no'].includes(b.transform)||
 (b.transform==='major_to_minor_2'&&!['money','signed'].includes(kind))||
 (b.transform==='upper'&&!['currency','country'].includes(kind))||
 (b.transform==='yes_no'&&kind!=='bool'))errors.push('INVALID_TRANSFORM:'+key);
 }
 for(const h of spec.ignored_headers){if(!spec.headers.includes(h)||used.has(h)){errors.push('INVALID_IGNORED_HEADER');continue}used.add(h)}
 if(used.size!==spec.headers.length)errors.push('UNACCOUNTED_HEADER');
 return errors;
}
export function approveMapping(db:DatabaseSync,tenant:string,user:string,spec:MappingSpec,now=Date.now()):Response{
 if(!membership(db,tenant,user,true))return response(403,{error:'forbidden'});
 const errors=mappingIssues(spec);if(errors.length)return response(422,{error:'INVALID_MAPPING',issues:errors});
 return tx(db,()=>{
  const old=db.prepare('SELECT version,dataset FROM mapping_versions WHERE tenant_id=? AND mapping_id=? ORDER BY version DESC LIMIT 1').get(tenant,spec.mapping_id);
  if(Number(old?.version??0)!==spec.expected_version||old&&old.dataset!==spec.dataset)return response(409,{error:'MAPPING_VERSION_CONFLICT'});
  const version=spec.expected_version+1;
  db.prepare('INSERT INTO mapping_versions VALUES(?,?,?,?,?,?,?,?,?)').run(tenant,spec.mapping_id,version,spec.dataset,JSON.stringify(spec.headers),JSON.stringify(spec.fields),JSON.stringify(spec.ignored_headers),user,now);
  audit(db,tenant,user,'mapping_approved',spec.mapping_id+':'+version);
  return response(201,{mapping_id:spec.mapping_id,version,dataset:spec.dataset,fixture_only:true});
 });
}
function mapping(db:DatabaseSync,tenant:string,id:string,version:number):Mapping|undefined{
 if(!mappingId(id)||!validVersion(version))return;
 const m=db.prepare('SELECT * FROM mapping_versions WHERE tenant_id=? AND mapping_id=? AND version=?').get(tenant,id,version);
 if(m)return {mapping_id:String(m.mapping_id),version:Number(m.version),dataset:m.dataset as Dataset,headers:JSON.parse(String(m.headers_json)),fields:JSON.parse(String(m.fields_json)),ignored_headers:JSON.parse(String(m.ignored_json))};
}
function convert(dataset:Dataset,field:string,kind:RuleType,raw:string,transform:Transform):Cell{
 if(raw===''){if(nullableField(dataset,field))return null;throw Error('REQUIRED')}
 // Never parse locale separators, exponent notation, floating point money or unspecified dates.
 if(raw!==raw.trim()&&kind!=='text')throw Error('UNAPPROVED_WHITESPACE');
 let v:Cell=raw;
 if(transform==='upper')v=raw.toUpperCase();
 if(kind==='qty'||kind==='money'||kind==='signed'){
  const pattern=kind==='signed'?/^-?(?:0|[1-9]\d*)$/:/^(?:0|[1-9]\d*)$/;
  let int:bigint;
  if(transform==='major_to_minor_2'){
   const p=kind==='signed'?/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/:/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
   if(!p.test(raw))throw Error('INVALID_AMOUNT');
   const [whole,fraction='']=raw.replace(/^-/, '').split('.');
   int=(BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0')))*(raw.startsWith('-')?-1n:1n);
  }else{if(!pattern.test(raw))throw Error('INVALID_INTEGER');int=BigInt(raw)}
  if(int>BigInt(Number.MAX_SAFE_INTEGER)||int<BigInt(Number.MIN_SAFE_INTEGER))throw Error('OUT_OF_RANGE');
  v=Number(int);
 }else if(kind==='bool'){
  if(transform==='yes_no'){if(raw!=='yes'&&raw!=='no')throw Error('INVALID_BOOLEAN');v=raw==='yes'}
  else {if(raw!=='true'&&raw!=='false')throw Error('INVALID_BOOLEAN');v=raw==='true'}
 }
 if(!validCell(kind,v))throw Error('INVALID_VALUE');
 return v;
}
function latestRows(db:DatabaseSync,tenant:string){
 return db.prepare('SELECT r.dataset,r.row_key,r.revision,r.body,r.source_id,r.source_row FROM canonical_rows r WHERE r.tenant_id=? AND r.revision=(SELECT max(x.revision) FROM canonical_rows x WHERE x.tenant_id=r.tenant_id AND x.dataset=r.dataset AND x.row_key=r.row_key) ORDER BY r.dataset,r.row_key').all(tenant);
}
function currentHash(db:DatabaseSync,tenant:string):string{return sha(JSON.stringify(latestRows(db,tenant)))}
function buildPreview(db:DatabaseSync,tenant:string,uploadId:string,m:Mapping,baseHash:string):Preview|undefined{
 const s=db.prepare('SELECT dataset,status,sha256,payload,header_json,row_count FROM source_uploads WHERE tenant_id=? AND id=?').get(tenant,uploadId);
 if(!s||s.status!=='ready_for_mapping'||s.dataset!==m.dataset)return;
 const errors:Preview['errors']=[],rows:Preview['rows']=[];
 const err=(logical_row:number,field:string,code:string)=>errors.push({logical_row,field,code});
 const sourceSha=String(s.sha256),raw=s.payload as Uint8Array;
 const out=()=>({upload_id:uploadId,dataset:m.dataset,source_sha:sourceSha,mapping:m,rows,errors,preview_hash:sha(JSON.stringify({sourceSha,m,rows,errors,baseHash,contract:VERSION}))});
 if(sha(raw)!==sourceSha){err(0,'source','HASH_MISMATCH');return out()}
 let p:ReturnType<typeof parseCsv>;
 try{p=parseCsv(raw)}catch{err(0,'source','PARSE_RECHECK_FAILED');return out()}
 const staged=db.prepare('SELECT row_no,cells,formula_count FROM staged_csv_rows WHERE tenant_id=? AND upload_id=? ORDER BY row_no').all(tenant,uploadId);
 if(JSON.stringify(p.headers)!==s.header_json||staged.length!==p.rows.length||Number(s.row_count)!==p.rows.length||staged.some((r,i)=>Number(r.row_no)!==i+2||String(r.cells)!==JSON.stringify(p.rows[i])||Number(r.formula_count)!==p.formulaCounts[i])){
  err(0,'source','STAGING_MISMATCH');return out()
 }
 if(JSON.stringify(p.headers)!==JSON.stringify(m.headers)){err(1,'header','MAPPING_HEADER_MISMATCH');return out()}
 const contract=SCHEMAS[m.dataset] as Record<string,RuleType>; const seen=new Set<string>();
 for(const [i,cells] of p.rows.entries()){
  const n=i+2;if(p.formulaCounts[i]>0){err(n,'row','FORMULA_LIKE');continue}
  const row:Row={};let before=errors.length;
  for(const [field,kind] of Object.entries(contract)){
   const b=m.fields[field];const rawCell=cells[m.headers.indexOf(b.header)];
   try{row[field]=convert(m.dataset,field,kind,rawCell,b.transform)}catch(e){err(n,field,e instanceof Error?e.message:'INVALID_VALUE')}
  }
  if(before!==errors.length)continue;
  // Only explicitly supported two-decimal currencies; no FX conversion or rate assumption.
  if(Object.values(m.fields).some(b=>b.transform==='major_to_minor_2')&&!['CAD','USD'].includes(String(row.currency))){err(n,'currency','UNSUPPORTED_MINOR_UNIT');continue}
  const issues=validateRow(m.dataset,row);for(const issue of issues)err(n,'row','CONTRACT:'+issue);
  if(issues.length)continue;
  const key=canonicalKey(m.dataset,row);
  if(seen.has(key)){err(n,'row','DUPLICATE_PRIMARY_KEY');continue}seen.add(key);
  rows.push({logical_row:n,body:row,row_key:key});
 }
 return out();
}
export function previewUpload(db:DatabaseSync,tenant:string,user:string,uploadId:string,id:string,version:number):Response{
 if(!membership(db,tenant,user))return response(403,{error:'forbidden'});
 const m=mapping(db,tenant,id,version);if(!m)return response(404,{error:'not found'});
 const p=buildPreview(db,tenant,uploadId,m,currentHash(db,tenant));if(!p)return response(404,{error:'not found or not ready'});
 audit(db,tenant,user,'mapping_preview',uploadId);
 return response(p.errors.length?422:200,{upload_id:p.upload_id,dataset:p.dataset,mapping_id:id,mapping_version:version,preview_hash:p.preview_hash,valid_rows:p.rows.length,error_count:p.errors.length,errors:p.errors.slice(0,100),sample:p.rows.slice(0,5).map(r=>({logical_row:r.logical_row,data:r.body})),fixture_only:true});
}
export function promoteBatch(db:DatabaseSync,tenant:string,user:string,items:Selection[],now=Date.now()):Response{
 if(!membership(db,tenant,user,true))return response(403,{error:'forbidden'});
 if(!Array.isArray(items)||items.length<1||items.length>32||items.some(i=>!obj(i)||typeof i.upload_id!=='string'||!mappingId(i.mapping_id)||!validVersion(i.version)||typeof i.preview_hash!=='string'||!/^[a-f0-9]{64}$/.test(i.preview_hash))||new Set(items.map(i=>i.upload_id)).size!==items.length)return response(400,{error:'INVALID_BATCH'});
 // Sort for retry identity. All write operations and merged cross-record validation in one transaction.
 const ordered=items.map(i=>({upload_id:i.upload_id,mapping_id:i.mapping_id,version:i.version,preview_hash:i.preview_hash})).sort((a,b)=>a.upload_id.localeCompare(b.upload_id));
 const fingerprint=sha(JSON.stringify(ordered));
 return tx(db,()=>{
 const prior=db.prepare('SELECT id,inserted_count,revised_count,unchanged_count FROM promotion_batches WHERE tenant_id=? AND fingerprint=?').get(tenant,fingerprint);
 if(prior)return response(200,{batch_id:prior.id,inserted:prior.inserted_count,revised:prior.revised_count,unchanged:prior.unchanged_count,duplicate:true,fixture_only:true});
 const base=currentHash(db,tenant),previews:Preview[]=[];let total=0;
 for(const i of ordered){
  if(db.prepare('SELECT 1 FROM promotion_uploads WHERE tenant_id=? AND upload_id=?').get(tenant,i.upload_id))return response(409,{error:'UPLOAD_ALREADY_PROMOTED'});
  const m=mapping(db,tenant,i.mapping_id,i.version);if(!m)return response(404,{error:'not found'});
  // A newer mapping must be reviewed explicitly; old approved versions remain historical, not new approvals.
  const latest=db.prepare('SELECT max(version) AS version FROM mapping_versions WHERE tenant_id=? AND mapping_id=?').get(tenant,i.mapping_id);
  if(Number(latest?.version)!==i.version)return response(409,{error:'MAPPING_SUPERSEDED'});
  const p=buildPreview(db,tenant,i.upload_id,m,base);
  if(!p)return response(404,{error:'not found or not ready'});
  if(p.preview_hash!==i.preview_hash)return response(409,{error:'STALE_PREVIEW'});
  if(p.errors.length||!p.rows.length)return response(422,{error:'ROW_VALIDATION_FAILED',upload_id:i.upload_id,error_count:p.errors.length});
  total+=p.rows.length;if(total>5000)return response(413,{error:'BATCH_ROW_LIMIT'});previews.push(p);
 }
 const latest=latestRows(db,tenant);
 const maps=new Map<Dataset,Map<string,Row>>((Object.keys(SCHEMAS) as Dataset[]).map(d=>[d,new Map()]));
 const existing=new Map<string,typeof latest[number]>();
 const scoped=(dataset:Dataset,key:string)=>JSON.stringify([dataset,key]);
 for(const r of latest){maps.get(r.dataset as Dataset)!.set(String(r.row_key),JSON.parse(String(r.body)));existing.set(scoped(r.dataset as Dataset,String(r.row_key)),r)}
 const batchKeys=new Set<string>();let inserted=0,revised=0,unchanged=0;
 const plans:{p:Preview,source_id:string,sourceExists:boolean,entries:{logical_row:number,body:Row,row_key:string,revision:number,disposition:'inserted'|'revised'|'unchanged'}[]}[]=[];
 for(const p of previews){
  const known=db.prepare('SELECT id FROM source_files WHERE tenant_id=? AND dataset=? AND sha256=?').get(tenant,p.dataset,p.source_sha);
  const plan:typeof plans[number]={p,source_id:known?String(known.id):'UPLOAD-'+p.upload_id,sourceExists:!!known,entries:[]};
  for(const r of p.rows){
   const key=scoped(p.dataset,r.row_key);if(batchKeys.has(key))return response(422,{error:'DUPLICATE_BATCH_KEY',dataset:p.dataset});batchKeys.add(key);
   const old=existing.get(key);const same=old&&JSON.stringify(JSON.parse(String(old.body)))===JSON.stringify(r.body);
   const disposition=same?'unchanged':old?'revised':'inserted';
   // Reinterpreting evidence that was already canonical requires separate correction workflow.
   if(known&&!same)return response(409,{error:'SOURCE_INTERPRETATION_CONFLICT'});
   if(disposition==='unchanged')unchanged++;else if(disposition==='revised')revised++;else inserted++;
   plan.entries.push({...r,revision:old?(same?Number(old.revision):Number(old.revision)+1):1,disposition});
   maps.get(p.dataset)!.set(r.row_key,r.body);
  }
  plans.push(plan);
 }
 const packet:Packet={schema_version:VERSION,fixture_only:true,tenant_id:tenant,datasets:Object.fromEntries([...maps].map(([d,m])=>[d,[...m.values()]])) as Packet['datasets']};
 const problems=validatePacket(packet);if(problems.length)return response(422,{error:'MERGED_PACKET_VALIDATION_FAILED',error_count:problems.length,affected_datasets:[...new Set(problems.map(p=>p.split(/[:\[]/)[0]))]});
 const batch=randomUUID();
 db.prepare('INSERT INTO promotion_batches VALUES(?,?,?,?,?,?,?,?)').run(tenant,batch,fingerprint,user,now,inserted,revised,unchanged);
 for(const plan of plans){
  const p=plan.p;
  if(!plan.sourceExists)db.prepare('INSERT INTO source_files(tenant_id,id,dataset,sha256,row_count,stage) VALUES(?,?,?,?,?,?)').run(tenant,plan.source_id,p.dataset,p.source_sha,p.rows.length,'normalized');
  db.prepare('INSERT INTO promotion_uploads VALUES(?,?,?,?,?,?,?)').run(tenant,p.upload_id,batch,p.mapping.mapping_id,p.mapping.version,p.preview_hash,plan.source_id);
  for(const r of plan.entries){
   if(r.disposition!=='unchanged')db.prepare('INSERT INTO canonical_rows(tenant_id,dataset,row_key,source_id,source_row,revision,body) VALUES(?,?,?,?,?,?,?)').run(tenant,p.dataset,r.row_key,plan.source_id,r.logical_row,r.revision,JSON.stringify(r.body));
   db.prepare('INSERT INTO promotion_rows VALUES(?,?,?,?,?,?,?)').run(tenant,p.upload_id,r.logical_row,p.dataset,r.row_key,r.revision,r.disposition);
  }
 }
 audit(db,tenant,user,'batch_promoted',batch);
 return response(201,{batch_id:batch,inserted,revised,unchanged,duplicate:false,fixture_only:true});
 });
}
