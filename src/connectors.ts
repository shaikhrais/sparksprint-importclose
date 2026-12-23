/** W12: synthetic read-only connector boundary; no network transport, credentials or live API. */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {SCHEMAS,VERSION,canonicalKey,validatePacket,type Dataset,type Packet,type Row} from './contract.ts';
import {LIMITS} from './csv.ts';
export const PROVIDERS={
 erp:['suppliers','purchase_orders','invoices'],
 warehouse:['receipts','inspections'],
 logistics:['shipments','documents','freight'],
 accounting:['ledger','payments','cost_policies','cost_components'],
 customs_export:['customs','statements','postings','broker_lines']
} as const satisfies Record<string,readonly Dataset[]>;
export type Provider=keyof typeof PROVIDERS;
export type Fixture='exception'|'clean';
export const DATE='2026-12-23', EXPIRY='2026-12-24', PERIOD='2026-11';
const datasets=Object.keys(SCHEMAS) as Dataset[], hash=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex');
type Scope={fixture_only:true,mode:'read_only',scope_id:string,tenant:string,period:string,provider:Provider};
type Request=Scope&{dataset:Dataset,cursor:string|null};
type Page={scope:Scope,dataset:Dataset,rows:Row[],next:string|null};
type FileMeta={dataset:Dataset,filename:string,row_count:number,sha256:string,tenant_id:string};
type Manifest={fixture_only:true,tenant_id:string,schema_version:string,files:FileMeta[]};
export type Collected={dataset:Dataset,provider:Provider,filename:string,bytes:Buffer,sha256:string,rows:number};
export type Fault=(request:Readonly<Request>,attempt:number,page:Page)=>Page;
export class RetryableRead extends Error{}
const fail=(code:string):never=>{throw Error(code)};
function fixture(name:Fixture){
 if(name!=='exception'&&name!=='clean')fail('UNKNOWN_FIXTURE');
 const dir=new URL('../fixtures/'+name+'/',import.meta.url),packet=JSON.parse(readFileSync(new URL('packet.json',dir),'utf8')) as Packet,manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8')) as Manifest;
 const tenant=name==='exception'?'TENANT-DEMO-A':'TENANT-DEMO-B';
 if(packet.fixture_only!==true||packet.tenant_id!==tenant||validatePacket(packet).length||manifest.fixture_only!==true||manifest.tenant_id!==tenant||manifest.schema_version!==VERSION||manifest.files.length!==datasets.length||new Set(manifest.files.map(f=>f.dataset)).size!==datasets.length||manifest.files.some(f=>!datasets.includes(f.dataset)||f.tenant_id!==tenant||f.filename!==f.dataset+'.csv'||!Number.isSafeInteger(f.row_count)||f.row_count<0||!(/^[a-f0-9]{64}$/.test(f.sha256))))fail('FIXTURE_MANIFEST_INVALID');
 return {packet,manifest,tenant};
}
const scopeFor=(tenant:string,provider:Provider):Scope=>({fixture_only:true,mode:'read_only',scope_id:'MOCK-'+tenant+'-'+provider+'-'+PERIOD,tenant,period:PERIOD,provider});
const cursorFor=(s:Scope,d:Dataset,offset:number)=>hash(JSON.stringify([s.scope_id,d,offset]));
const scopeMatches=(a:Scope,b:Scope)=>a&&Object.keys(b).every(k=>a[k as keyof Scope]===b[k as keyof Scope]);
function quote(x:unknown){return '"'+String(x===null?'':x).replaceAll('"','""')+'"'}
export function mockConnector(name:Fixture,provider:Provider,clock:()=>string=()=>DATE,fault?:Fault){
 if(!Object.hasOwn(PROVIDERS,provider))fail('UNKNOWN_PROVIDER');
 const {packet,tenant}=fixture(name),scope=scopeFor(tenant,provider),allowed:readonly Dataset[]=PROVIDERS[provider];
 let revoked=false,authorized=false,reads=0;
 const attempts=new Map<string,number>();
 function assert(request:Scope){
  const now=clock();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(now)||!Number.isFinite(Date.parse(now))||new Date(now).toISOString().slice(0,10)!==now||!authorized||revoked||now<DATE||now>=EXPIRY||!scopeMatches(request,scope))fail('MOCK_SCOPE_DENIED');
 }
 function authorize(request:Scope){if(revoked||!scopeMatches(request,scope)||clock()!==DATE)fail('MOCK_SCOPE_DENIED');authorized=true;}
 function read(request:Request){
  assert(request);if(!allowed.includes(request.dataset))fail('DATASET_NOT_ALLOWED');
  const all=packet.datasets[request.dataset];let offset=0;
  if(request.cursor!==null){offset=-1;for(let i=2;i<all.length;i+=2)if(cursorFor(scope,request.dataset,i)===request.cursor){offset=i;break}if(offset<0)fail('INVALID_CURSOR')}
  const next=offset+2<all.length?cursorFor(scope,request.dataset,offset+2):null;
  const page:Page={scope:{...scope},dataset:request.dataset,rows:structuredClone(all.slice(offset,offset+2)),next};
  const key=request.dataset+':'+(request.cursor??'first'),n=(attempts.get(key)??0)+1;attempts.set(key,n);reads++;
  return fault?fault(Object.freeze({...request}),n,page):page;
 }
 return {scope:()=>({...scope}),authorize,assert,read,revoke:()=>{revoked=true},reads:()=>reads};
}
export const liveAdmission=()=>({allowed:false,mode:'fixture_only',reasons:['customer and provider authorization absent','real schema and read-only provider permissions not qualified','staging identity, secrets, retention and operational review unresolved']});
export function connectLive():never{return fail('LIVE_CONNECTOR_DISABLED')}
export function collectFixtureBatch(name:Fixture,options:{clock?:()=>string,fault?:Fault}={}){
 const {manifest,tenant}=fixture(name),connections=(Object.keys(PROVIDERS) as Provider[]).map(p=>mockConnector(name,p,options.clock,options.fault));
 const files:Collected[]=[];let pages=0,retries=0;
 for(const c of connections){
  const scope=c.scope();c.authorize(scope);
  for(const dataset of PROVIDERS[scope.provider]){
   const rows:Row[]=[],seen=new Set<string>();let cursor:string|null=null,pageCount=0;
   do{
    if(++pageCount>Math.ceil(LIMITS.rows/2)+1)fail('PAGE_LIMIT');
    const request:Request={...scope,dataset,cursor};let page:Page|undefined;
    for(let attempt=1;attempt<=3;attempt++){
     c.assert(scope);
     try{page=c.read(request);break}catch(e){if(!(e instanceof RetryableRead))throw e;if(attempt===3)fail('RETRY_EXHAUSTED');retries++}
    }
    if(!page||!scopeMatches(page.scope,scope)||page.dataset!==dataset||!Array.isArray(page.rows)||page.rows.length>2||(!page.rows.length&&page.next!==null))fail('INVALID_PAGE');
    pages++;
    for(const row of page.rows){
     if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!Object.hasOwn(SCHEMAS[dataset],k)))fail('INVALID_PAGE_ROW');
     const key=canonicalKey(dataset,row);if(seen.has(key))fail('DUPLICATE_SOURCE_KEY');seen.add(key);rows.push(row);if(rows.length>LIMITS.rows)fail('ROW_LIMIT');
    }
    if(page.next!==null&&(page.rows.length!==2||page.next!==cursorFor(scope,dataset,rows.length)||page.next===cursor))fail('INVALID_NEXT_CURSOR');
    cursor=page.next;
   }while(cursor!==null);
   const keys=Object.keys(SCHEMAS[dataset]),bytes=Buffer.from([keys.map(quote).join(','),...rows.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n')+'\r\n'),sha256=hash(bytes);
   const expected=manifest.files.find(f=>f.dataset===dataset);
   if(!expected||bytes.byteLength>LIMITS.bytes||expected.row_count!==rows.length||expected.sha256!==sha256)fail('SNAPSHOT_MISMATCH');
   files.push({dataset,provider:scope.provider,filename:expected.filename,bytes,sha256,rows:rows.length});
  }
 }
 if(files.length!==datasets.length||new Set(files.map(f=>f.dataset)).size!==datasets.length||files.reduce((n,f)=>n+f.rows,0)>5000)fail('INCOMPLETE_BATCH');
 // No payloads handed to ingestion until every source and scope has passed.
 const assertAuthorized=()=>{for(const c of connections)c.assert(c.scope())};
 assertAuthorized();
 return {fixture_only:true as const,tenant,period:PERIOD,files,pages,retries,reads:connections.reduce((n,c)=>n+c.reads(),0),snapshot_sha:hash(JSON.stringify(files.map(f=>[f.dataset,f.sha256]))),assertAuthorized};
}
