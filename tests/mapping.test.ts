import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {runNext} from '../src/ingestion.ts';
import {SCHEMAS,canonicalKey,type Dataset,type Packet} from '../src/contract.ts';
import {type MappingSpec,type Selection} from '../src/mapping.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',txt=(v:string)=>Buffer.from(v),body=(r:{body:unknown})=>r.body as Record<string,unknown>;
function setup(seed=false){const db=openLocal();loadFixtures(db,seed);const service=createLocalService(db);return {db,service,a:service.issueFixtureSession('ALICE'),b:service.issueFixtureSession('BOB'),analyst:service.issueFixtureSession('ANALYST')}}
type Ctx=ReturnType<typeof setup>;
const spec=(dataset:Dataset,id=dataset,expected_version=0):MappingSpec=>({mapping_id:id,dataset,expected_version,headers:Object.keys(SCHEMAS[dataset]),fields:Object.fromEntries(Object.keys(SCHEMAS[dataset]).map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]});
function stage(c:Ctx,tenant:string,token:string,dataset:Dataset,bytes:Uint8Array,now=0){
 const r=c.service.upload(token,tenant,{dataset,filename:dataset+'.csv',mime:'text/csv',bytes,fixture_only:true},now);assert.equal(r.status,202);assert.equal(runNext(c.db,now),'succeeded');return String(body(r).upload_id);
}
function approve(c:Ctx,tenant:string,token:string,m:MappingSpec){const r=c.service.approveMapping(token,tenant,m,0);assert.equal(r.status,201);return Number(body(r).version)}
function preview(c:Ctx,tenant:string,token:string,upload_id:string,mapping_id:string,version=1):Selection{
 const r=c.service.previewUpload(token,tenant,upload_id,mapping_id,version);assert.equal(r.status,200,JSON.stringify(r.body));return {upload_id,mapping_id,version,preview_hash:String(body(r).preview_hash)};
}
function fixture(name:string,dataset:Dataset){return readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url))}
function supplierCsv(name:string,id='SUP-9'){return txt('supplier_id,name,country,certificate_status,certificate_expiry\n'+id+','+name+',CA,missing,\n')}
function full(c:Ctx,tenant:string,token:string,name:string){const items:Selection[]=[];for(const d of Object.keys(SCHEMAS) as Dataset[]){approve(c,tenant,token,spec(d));const u=stage(c,tenant,token,d,fixture(name,d));items.push(preview(c,tenant,token,u,d))}return items}
test('32-source upload → approved maps → typed rows → atomic promotion into two empty tenants',()=>{
 const c=setup();
 for(const [tenant,token,name] of [[A,c.a,'exception'],[B,c.b,'clean']]){
 const items=full(c,tenant,token,name);
 const result=c.service.promoteBatch(token,tenant,items,100);
 assert.equal(result.status,201,JSON.stringify(result.body));
 const expected=JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8')) as Packet;
 const count=Object.values(expected.datasets).reduce((n,r)=>n+r.length,0);assert.equal(body(result).inserted,count);assert.equal(body(result).revised,0);
 for(const [dataset,rows] of Object.entries(expected.datasets)){
 const actual=c.db.prepare('SELECT row_key,body FROM canonical_rows WHERE tenant_id=? AND dataset=?').all(tenant,dataset);
 assert.deepEqual(new Map(actual.map(r=>[r.row_key,JSON.parse(String(r.body))])),new Map(rows.map(r=>[canonicalKey(dataset as Dataset,r),r])));
 }
 assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_rows WHERE tenant_id=?').get(tenant)?.n,count);
 assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_uploads WHERE tenant_id=?').get(tenant)?.n,16);
 const retry=c.service.promoteBatch(token,tenant,[...items].reverse(),101);assert.equal(retry.status,200);assert.equal(body(retry).duplicate,true);assert.equal(body(retry).batch_id,body(result).batch_id);
 }
 assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_batches').get()?.n,2);c.db.close();
});
test('approval only customer admin, analysts preview only, cross tenant access denied',()=>{
 const c=setup(),wh=c.service.issueFixtureSession('WAREHOUSE');
 assert.equal(c.service.approveMapping(c.analyst,A,spec('suppliers')).status,403);
 assert.equal(c.service.approveMapping(c.a,B,spec('suppliers')).status,403);
 assert.equal(c.service.approveMapping('bad',A,spec('suppliers')).status,401);
 approve(c,A,c.a,spec('suppliers'));
 const u=stage(c,A,c.a,'suppliers',supplierCsv('Synthetic'));
 assert.equal(c.service.previewUpload(c.b,A,u,'suppliers',1).status,403);
 assert.equal(c.service.previewUpload(c.b,B,u,'suppliers',1).status,404);
 assert.equal(c.service.previewUpload(wh,A,u,'suppliers',1).status,403);
 const item=preview(c,A,c.analyst,u,'suppliers');
 assert.equal(c.service.promoteBatch(c.analyst,A,[item]).status,403);
 assert.equal(c.service.promoteBatch(c.b,A,[item]).status,403);
 assert.equal(c.service.promoteBatch(c.a,A,[item]).status,201);
 c.db.close();
});
test('approved mapping requires all fields and every header explicitly bound or ignored',()=>{
 const c=setup();const m=spec('suppliers');delete m.fields.name;
 assert.equal(c.service.approveMapping(c.a,A,m).status,422);
 const n=spec('suppliers');n.headers.push('Extra note');assert.equal(c.service.approveMapping(c.a,A,n).status,422);
 n.ignored_headers.push('Extra note');assert.equal(c.service.approveMapping(c.a,A,n).status,201);
 const bad=spec('invoices');bad.fields.unit_minor.transform='upper';assert.equal(c.service.approveMapping(c.a,A,bad).status,422);c.db.close();
});
test('mapping version conflict, immutability and stale-version promotion rejected',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));const u=stage(c,A,c.a,'suppliers',supplierCsv('Original'));const item=preview(c,A,c.a,u,'suppliers');
 assert.equal(c.service.approveMapping(c.a,A,spec('suppliers')).status,409);
 assert.equal(approve(c,A,c.a,spec('suppliers','suppliers',1)),2);
 assert.equal(c.service.promoteBatch(c.a,A,[item]).status,409);assert.equal(body(c.service.promoteBatch(c.a,A,[item])).error,'MAPPING_SUPERSEDED');
 assert.throws(()=>c.db.exec('DELETE FROM mapping_versions'));assert.throws(()=>c.db.exec("UPDATE mapping_versions SET approved_ms=123"));c.db.close();
});
test('unknown layout requires explicit alias mapping, exact currency minor conversion without float',()=>{
 const c=setup(true);
 const d='invoices';const headers=['Invoice','Line','PO','PO Line','Product','UOM','Qty','Currency','Unit dollars','Extended dollars','Memo'];
 const orig=spec(d,'alias-v1');orig.headers=headers;orig.fields=Object.fromEntries(Object.keys(SCHEMAS[d]).map((k,i)=>[k,{header:headers[i],transform:k==='currency'?'upper':k.endsWith('_minor')?'major_to_minor_2':'strict'}]));orig.ignored_headers=['Memo'];
 approve(c,A,c.a,orig);
 const po=c.db.prepare("SELECT body FROM canonical_rows WHERE tenant_id=? AND dataset='purchase_orders' LIMIT 1").get(A);
 const p=JSON.parse(String(po?.body));
 const raw=txt(headers.join(',')+'\nINV-ALIAS,1,'+p.po_id+','+p.line_id+','+p.sku+','+p.uom+',2,cad,12.50,25.00,synthetic\n');
 const u=stage(c,A,c.a,d,raw);const pr=c.service.previewUpload(c.a,A,u,'alias-v1',1);
 assert.equal(pr.status,200,JSON.stringify(pr.body));const row=(body(pr).sample as {data:Record<string,unknown>}[])[0].data;
 assert.equal(row.unit_minor,1250);assert.equal(row.line_minor,2500);assert.equal(row.currency,'CAD');
 const item=preview(c,A,c.a,u,'alias-v1');
 assert.equal(c.service.promoteBatch(c.a,A,[item]).status,201);c.db.close();
});
test('required blank, unsupported currency conversion, locale ambiguity and formula values blocked',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));let u=stage(c,A,c.a,'suppliers',txt('supplier_id,name,country,certificate_status,certificate_expiry\nSUP-1,,CA,missing,\n'));
 let pr=c.service.previewUpload(c.a,A,u,'suppliers',1);assert.equal(pr.status,422);assert.ok(JSON.stringify(pr.body).includes('REQUIRED'));
 u=stage(c,A,c.a,'suppliers',supplierCsv('=1+1','SUP-2'));pr=c.service.previewUpload(c.a,A,u,'suppliers',1);assert.equal(pr.status,422);assert.ok(JSON.stringify(pr.body).includes('FORMULA_LIKE'));
 const m=spec('payments');m.fields.amount_minor.transform='major_to_minor_2';approve(c,A,c.a,m);
 for(const [curr,value,code] of [['JPY','12.00','UNSUPPORTED_MINOR_UNIT'],['CAD','12.345','INVALID_AMOUNT'],['CAD','1e4','INVALID_AMOUNT'],['CAD','900719925474099.99','OUT_OF_RANGE']]){
 const bytes=txt('payment_id,account_ref,reference,date,currency,amount_minor\nP1,A1,R1,2026-12-01,'+curr+','+value+'\n');const id=stage(c,A,c.a,'payments',bytes);
 const r=c.service.previewUpload(c.a,A,id,'payments',1);assert.equal(r.status,422);assert.ok(JSON.stringify(r.body).includes(code));
 }c.db.close();
});
test('optional missing date becomes null, strict date does not guess locale',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));const id=stage(c,A,c.a,'suppliers',supplierCsv('Blank date'));const pr=c.service.previewUpload(c.a,A,id,'suppliers',1);
 assert.equal(pr.status,200);assert.equal((body(pr).sample as {data:Record<string,unknown>}[])[0].data.certificate_expiry,null);
 const invalid=stage(c,A,c.a,'suppliers',txt('supplier_id,name,country,certificate_status,certificate_expiry\nS1,Example,CA,present,12/01/2026\n'));assert.equal(c.service.previewUpload(c.a,A,invalid,'suppliers',1).status,422);c.db.close();
});
test('header order mismatch and staged cell tamper verified against original evidence',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));
 const id=stage(c,A,c.a,'suppliers',txt('name,supplier_id,country,certificate_status,certificate_expiry\nX,S1,CA,missing,\n'));
 const p=c.service.previewUpload(c.a,A,id,'suppliers',1);assert.equal(p.status,422);assert.ok(JSON.stringify(p.body).includes('MAPPING_HEADER_MISMATCH'));
 const other=stage(c,A,c.a,'suppliers',supplierCsv('Original'));c.db.prepare("UPDATE staged_csv_rows SET cells='[]' WHERE tenant_id=? AND upload_id=?").run(A,other);
 const q=c.service.previewUpload(c.a,A,other,'suppliers',1);assert.equal(q.status,422);assert.ok(JSON.stringify(q.body).includes('STAGING_MISMATCH'));c.db.close();
});
test('orphan dependencies block entire batch; no canonical or promotion writes',()=>{
 const c=setup();approve(c,A,c.a,spec('purchase_orders'));const upload=stage(c,A,c.a,'purchase_orders',fixture('exception','purchase_orders'));const item=preview(c,A,c.a,upload,'purchase_orders');
 const r=c.service.promoteBatch(c.a,A,[item]);assert.equal(r.status,422);assert.equal(body(r).error,'MERGED_PACKET_VALIDATION_FAILED');
 assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows').get()?.n,0);assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_batches').get()?.n,0);c.db.close();
});
test('duplicate business key inside a file or between files prevents promotion',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));
 const id=stage(c,A,c.a,'suppliers',txt('supplier_id,name,country,certificate_status,certificate_expiry\nS1,One,CA,missing,\nS1,Two,CA,missing,\n'));
 const p=c.service.previewUpload(c.a,A,id,'suppliers',1);assert.equal(p.status,422);assert.ok(JSON.stringify(p.body).includes('DUPLICATE_PRIMARY_KEY'));
 const x=stage(c,A,c.a,'suppliers',supplierCsv('One'));const y=stage(c,A,c.a,'suppliers',supplierCsv('Two'));const r=c.service.promoteBatch(c.a,A,[preview(c,A,c.a,x,'suppliers'),preview(c,A,c.a,y,'suppliers')]);assert.equal(body(r).error,'DUPLICATE_BATCH_KEY');assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows').get()?.n,0);c.db.close();
});
test('amendment appends revision, prior preview stale, latest reads one active row',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));
 const x=stage(c,A,c.a,'suppliers',supplierCsv('First'));const y=stage(c,A,c.a,'suppliers',supplierCsv('Revised'));
 const first=preview(c,A,c.a,x,'suppliers'),old=preview(c,A,c.a,y,'suppliers');
 assert.equal(c.service.promoteBatch(c.a,A,[first]).status,201);
 assert.equal(body(c.service.promoteBatch(c.a,A,[old])).error,'STALE_PREVIEW');
 const fresh=preview(c,A,c.a,y,'suppliers');const r=c.service.promoteBatch(c.a,A,[fresh]);assert.equal(r.status,201);assert.equal(body(r).revised,1);
 const rows=c.db.prepare('SELECT revision,body FROM canonical_rows WHERE tenant_id=? AND dataset=? ORDER BY revision').all(A,'suppliers');assert.equal(rows.length,2);assert.equal(JSON.parse(String(rows[0].body)).name,'First');assert.equal(JSON.parse(String(rows[1].body)).name,'Revised');
 const seen=body(c.service.readRows(c.a,A,'suppliers')).rows as {revision:number,data:Record<string,unknown>}[];assert.equal(seen.length,1);assert.equal(seen[0].revision,2);assert.equal(seen[0].data.name,'Revised');
 assert.throws(()=>c.db.exec('DELETE FROM promotion_rows'));c.db.close();
});
test('existing fixture source hashes map unchanged without duplicate canonical rows; independent lineage',()=>{
 const c=setup(true);const before=c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(A)?.n;
 const items=full(c,A,c.a,'exception');const r=c.service.promoteBatch(c.a,A,items);assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(body(r).unchanged,before);assert.equal(body(r).inserted,0);
 assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(A)?.n,before);assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_rows WHERE tenant_id=?').get(A)?.n,before);c.db.close();
});
test('upgrade existing fixture v2 identity keys to stable v3 canonical keys',()=>{
 const dir=mkdtempSync(join(tmpdir(),'importclose-w04-'));const file=join(dir,'upgrade.sqlite');try{
 let db=new DatabaseSync(file);for(const m of ['0001_foundation.sql','0002_ingestion.sql'])db.exec(readFileSync(new URL('../migrations/'+m,import.meta.url),'utf8'));db.exec('PRAGMA user_version=2');
 const row={supplier_id:'S1',name:'Synthetic',country:'CA',certificate_status:'missing',certificate_expiry:null};
 db.prepare('INSERT INTO tenants(id,label,fixture_only) VALUES(?,?,1)').run(A,'Synthetic');db.prepare('INSERT INTO source_files(tenant_id,id,dataset,sha256,row_count,stage) VALUES(?,?,?,?,?,?)').run(A,'SRC-suppliers','suppliers','a'.repeat(64),1,'synthetic_verified');
 db.prepare('INSERT INTO canonical_rows VALUES(?,?,?,?,?,?,?)').run(A,'suppliers','1','SRC-suppliers',1,1,JSON.stringify(row));db.close();
 db=openLocal(file);assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,16);const r=db.prepare('SELECT row_key,source_id,source_row FROM canonical_rows').get();assert.equal(r?.row_key,canonicalKey('suppliers',row));assert.equal(r?.source_id,'SRC-suppliers');assert.equal(r?.source_row,1);db.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('valid and orphan uploads in one batch cannot partially commit',()=>{
 const c=setup();approve(c,A,c.a,spec('suppliers'));approve(c,A,c.a,spec('purchase_orders'));
 const a=stage(c,A,c.a,'suppliers',supplierCsv('Unrelated supplier','S-UNRELATED'));
 const b=stage(c,A,c.a,'purchase_orders',fixture('exception','purchase_orders'));
 const result=c.service.promoteBatch(c.a,A,[preview(c,A,c.a,a,'suppliers'),preview(c,A,c.a,b,'purchase_orders')]);
 assert.equal(body(result).error,'MERGED_PACKET_VALIDATION_FAILED');
 assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows').get()?.n,0);
 assert.equal(c.db.prepare('SELECT count(*) n FROM promotion_uploads').get()?.n,0);
 c.db.close();
});
test('signed major amount exact cents, explicit yes/no only and no silent rate conversion',()=>{
 const c=setup(true);
 const m=spec('ledger','major');m.fields.closing_minor.transform='major_to_minor_2';approve(c,A,c.a,m);
 const u=stage(c,A,c.a,'ledger',txt('ledger_id,account_ref,period_end,currency,closing_minor\nLEDGER-NEW,FICT-RM-1,2026-11-30,CAD,-12.09\n'));
 const p=c.service.previewUpload(c.a,A,u,'major',1);assert.equal(p.status,200);assert.equal((body(p).sample as {data:Record<string,unknown>}[])[0].data.closing_minor,-1209);
 const n=spec('cost_policies','yesno');n.fields.approved.transform='yes_no';approve(c,A,c.a,n);
 const sh=JSON.parse(String(c.db.prepare("SELECT body FROM canonical_rows WHERE tenant_id=? AND dataset='shipments'").get(A)?.body));
 const v=stage(c,A,c.a,'cost_policies',txt('policy_id,version,shipment_id,currency,basis,tax_treatment,approved\nPOLICY-NEW,1,'+sh.shipment_id+',CAD,accepted_units,recoverable,yes\n'));
 const p2=c.service.previewUpload(c.a,A,v,'yesno',1);assert.equal(p2.status,200);assert.equal((body(p2).sample as {data:Record<string,unknown>}[])[0].data.approved,true);c.db.close();
});
