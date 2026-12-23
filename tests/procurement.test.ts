import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {runNext} from '../src/ingestion.ts';
import {canonicalKey,SCHEMAS,type Dataset,type Row,type Packet} from '../src/contract.ts';
import {evaluateProcurement,type CanonicalInput,type Finding} from '../src/rules/procurement.ts';
import type {MappingSpec,Selection} from '../src/mapping.ts';
const A='TENANT-DEMO-A',B='TENANT-DEMO-B',D='2026-12-23',body=(r:{body:unknown})=>r.body as Record<string,unknown>;
const oracle=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
function input(name='clean'):CanonicalInput{
 const p=JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8')) as Packet;
 return Object.fromEntries(Object.entries(p.datasets).map(([d,rows])=>[d,rows.map((data,i)=>({data,evidence:{dataset:d as Dataset,row_key:canonicalKey(d as Dataset,data),revision:1,source_id:'SRC-'+d,source_row:i+1,source_sha256:'a'.repeat(64)}}))])) as CanonicalInput;
}
function replace(i:CanonicalInput,d:Dataset,index:number,changes:Row){const old=i[d][index];old.data={...old.data,...changes};old.evidence.row_key=canonicalKey(d,old.data)}
function add(i:CanonicalInput,d:Dataset,base:Row,changes:Row){const data={...base,...changes};i[d].push({data,evidence:{dataset:d,row_key:canonicalKey(d,data),revision:1,source_id:'SRC-'+d,source_row:i[d].length+1,source_sha256:'a'.repeat(64)}})}
function setup(seed=true){const db=openLocal();loadFixtures(db,seed);const service=createLocalService(db);return {db,service,a:service.issueFixtureSession('ALICE'),b:service.issueFixtureSession('BOB'),analyst:service.issueFixtureSession('ANALYST')}}
const codes=(findings:Finding[])=>findings.map(f=>f.rule_code);
test('exception oracle: supplier and PO issues with nominal cents and linked evidence; clean has zero findings',()=>{
 const ex=evaluateProcurement(input('exception'),A,D);assert.deepEqual(codes(ex.findings).sort(),oracle.exception.expected_issue_ids.filter((c:string)=>['SUP-01','PO-01'].includes(c)).sort());
 const po=ex.findings.find(f=>f.rule_code==='PO-01')!;assert.equal(po.observed.excess_qty,String(oracle.exception.invoice_excess_over_shipped_qty));assert.equal(po.nominal?.minor_units,'40000');assert.equal(po.nominal?.currency,'CAD');assert.deepEqual(new Set(po.evidence.map(e=>e.dataset)),new Set(['purchase_orders','invoices','shipments']));
 const clean=evaluateProcurement(input(),B,D);assert.deepEqual(clean.findings,[]);assert.ok(clean.coverage.every(c=>c.state==='evaluated_available_records'));
});
test('multiple valid partial shipments and invoices aggregate without duplicate or short-order false finding',()=>{
 const i=input();replace(i,'invoices',0,{invoiced_qty:200,line_minor:600000});replace(i,'shipments',0,{shipped_qty:180,packed_qty:180});
 add(i,'invoices',i.invoices[0].data,{invoice_id:'INV-PART-2',invoiced_qty:100,line_minor:300000});
 const ship2='SHIP-PART-2';add(i,'shipments',i.shipments[0].data,{shipment_id:ship2,bill_of_lading:'BOL-PART-2',packed_qty:120,shipped_qty:120});
 const originals=[...i.documents];for(const r of originals)add(i,'documents',r.data,{document_id:String(r.data.document_id)+'-P2',shipment_id:ship2});
 assert.equal(evaluateProcurement(i,A,D).findings.length,0);
 replace(i,'invoices',1,{invoiced_qty:110,line_minor:330000});
 const f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='PO-01')!;
 assert.equal(f.observed.excess_qty,'10');assert.equal(f.nominal?.minor_units,'30000');assert.equal(f.evidence.filter(e=>e.dataset==='shipments').length,2);
});
test('same-currency price differences signed exact cents, no speculative currency conversion',()=>{
 const i=input();replace(i,'invoices',0,{unit_minor:3125,line_minor:1562500});
 let f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='PO-03')!;assert.equal(f.nominal?.minor_units,'62500');
 replace(i,'invoices',0,{unit_minor:2975,line_minor:1487500});f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='PO-03')!;assert.equal(f.nominal?.minor_units,'-12500');
 replace(i,'invoices',0,{currency:'USD'});const out=evaluateProcurement(i,A,D);assert.deepEqual(codes(out.findings),['PO-04']);assert.equal(out.findings[0].nominal,undefined);
});
test('invoice over order and shipment quantity distinct, without overlapping amounts total',()=>{
 const i=input();replace(i,'invoices',0,{invoiced_qty:520,line_minor:1560000});replace(i,'shipments',0,{shipped_qty:510,packed_qty:510});
 const out=evaluateProcurement(i,A,D);assert.deepEqual(codes(out.findings),['PO-01','PO-02','PO-07']);assert.equal(out.findings.find(f=>f.rule_code==='PO-01')?.nominal?.minor_units,'30000');assert.equal(out.findings.filter(f=>f.nominal).length,1);
});
test('absent shipment or invoice source is unknown, not assumed zero',()=>{
 const i=input();i.shipments=[];i.documents=[];let out=evaluateProcurement(i,A,D);
 assert.ok(codes(out.findings).includes('PO-05'));assert.ok(!codes(out.findings).includes('PO-01'));assert.equal(out.coverage.find(c=>c.layer==='documents')?.state,'not_evaluated');
 const p=input();p.invoices=[];out=evaluateProcurement(p,A,D);assert.ok(codes(out.findings).includes('PO-06'));assert.equal(out.findings.find(f=>f.rule_code==='PO-06')?.observed.invoiced_qty,'unknown');
});
test('document metadata latest declared version selected; missing, unknown, conflicting and absent remain review',()=>{
 const i=input();const packing=i.documents.find(d=>d.data.document_kind==='packing_list')!;
 add(i,'documents',packing.data,{record_version:2,evidence_status:'missing'});
 const bill=i.documents.find(d=>d.data.document_kind==='bill_of_lading')!;
 add(i,'documents',bill.data,{document_id:'DOC-OTHER-BOL',evidence_status:'unknown'});
 i.documents=i.documents.filter(d=>d.data.document_kind!=='commercial_invoice');
 const out=evaluateProcurement(i,A,D);assert.deepEqual(codes(out.findings),['DOC-01','DOC-02','DOC-03']);
 assert.equal(out.findings[0].observed.evidence_status,'no_record');assert.equal(out.findings[1].observed.evidence_status,'missing');assert.equal(out.findings[1].evidence.filter(e=>e.dataset==='documents').length,1);assert.equal(out.findings[2].observed.evidence_status,'mixed');assert.equal(out.coverage.find(c=>c.layer==='documents')?.state,'incomplete');
});
test('supplier certificate expiry and incomplete per-shipment certificate metadata',()=>{
 const i=input();replace(i,'suppliers',0,{certificate_expiry:'2026-12-22'});let f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='SUP-01');assert.ok(f);
 replace(i,'suppliers',0,{certificate_expiry:'2026-12-23'});assert.equal(evaluateProcurement(i,A,D).findings.length,0);
 add(i,'shipments',i.shipments[0].data,{shipment_id:'SHIP-OTHER',bill_of_lading:'BOL-OTHER',shipped_qty:0,packed_qty:0});
 f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='SUP-02');assert.ok(f);
});
test('large safe row numbers aggregate using BigInt without rounding or overflow',()=>{
 const i=input();const max=Number.MAX_SAFE_INTEGER;replace(i,'purchase_orders',0,{ordered_qty:max,unit_minor:1});replace(i,'invoices',0,{invoiced_qty:max,line_minor:max,unit_minor:1});
 add(i,'invoices',i.invoices[0].data,{invoice_id:'INV-EXTRA'});
 replace(i,'shipments',0,{shipped_qty:max,packed_qty:max});
 const f=evaluateProcurement(i,A,D).findings.find(f=>f.rule_code==='PO-01')!;
 assert.equal(f.observed.invoiced_qty,'18014398509481982');assert.equal(f.nominal?.minor_units,'9007199254740991');
});
test('empty tenant explicit not evaluated not falsely clean; run source scoped',()=>{
 const c=setup(false);const run=c.service.runProcurement(c.a,A,D,100);assert.equal(run.status,201);
 assert.equal(body(run).finding_count,0);assert.ok((body(run).coverage as {state:string}[]).every(r=>r.state==='not_evaluated'));
 assert.equal(c.service.runProcurement(c.b,A,D).status,403);assert.equal(c.service.runProcurement('bad',A,D).status,401);
 assert.equal(c.service.runProcurement(c.a,A,'2026-02-30').status,400);c.db.close();
});
test('run persisted, deterministic idempotent same snapshot, tenant and roles scoped, evidence has source digest',()=>{
 const c=setup();const run=c.service.runProcurement(c.analyst,A,D,100);assert.equal(run.status,201,JSON.stringify(run.body));const id=String(body(run).run_id);
 assert.equal(body(run).finding_count,2);assert.equal(c.service.getReconciliationRun(c.a,A,id).status,200);
 assert.equal(c.service.getReconciliationRun(c.b,A,id).status,403);assert.equal(c.service.getReconciliationRun(c.b,B,id).status,404);
 const wh=c.service.issueFixtureSession('WAREHOUSE');assert.equal(c.service.runProcurement(wh,A,D).status,403);
 const repeat=c.service.runProcurement(c.a,A,D,101);assert.equal(repeat.status,200);assert.equal(body(repeat).duplicate,true);assert.equal(body(repeat).run_id,id);
 const findings=body(run).findings as Finding[];assert.ok(findings.every(f=>f.evidence.every(e=>e.source_sha256.length===64&&e.source_row>0)));
 assert.throws(()=>c.db.exec('DELETE FROM reconciliation_runs'));assert.throws(()=>c.db.exec("UPDATE reconciliation_findings SET severity='review'"));c.db.close();
});
test('run immutability and new canonical revision creates new run while prior finding persists',()=>{
 const c=setup();const first=c.service.runProcurement(c.a,A,D,100);assert.equal(first.status,201);const id=String(body(first).run_id);
 // Real W04 synthetic correction path (no direct source mutation).
 const dataset='suppliers',headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:'SUP-FIXTURE',expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};
 assert.equal(c.service.approveMapping(c.a,A,spec).status,201);
 const bytes=Buffer.from(headers.join(',')+'\nSUP-001,Fictitious Supplier 001,DE,present,2027-12-31\n');
 const upload=c.service.upload(c.a,A,{dataset,filename:'supplier.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(upload.status,202);assert.equal(runNext(c.db,0),'succeeded');
 const uploadId=String(body(upload).upload_id),preview=c.service.previewUpload(c.a,A,uploadId,'SUP-FIXTURE',1);assert.equal(preview.status,200);
 assert.equal(c.service.promoteBatch(c.a,A,[{upload_id:uploadId,mapping_id:'SUP-FIXTURE',version:1,preview_hash:String(body(preview).preview_hash)}]).status,201);
 const second=c.service.runProcurement(c.a,A,D,200);assert.equal(second.status,201);assert.notEqual(body(second).run_id,id);assert.ok((body(second).findings as Finding[]).some(f=>f.rule_code==='SUP-02'));assert.ok((body(c.service.getReconciliationRun(c.a,A,id)).findings as Finding[]).some(f=>f.rule_code==='SUP-01'));c.db.close();
});
test('full W03-W04 upload mapping promotion to W05 reconciliation in both tenants',()=>{
 const c=setup(false);
 for(const [tenant,token,name] of [[A,c.a,'exception'],[B,c.b,'clean']]){
 const items:Selection[]=[];
 for(const dataset of Object.keys(SCHEMAS) as Dataset[]){
  const headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:dataset,expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};
  assert.equal(c.service.approveMapping(token,tenant,spec).status,201);
  const bytes=readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url));
  const upl=c.service.upload(token,tenant,{dataset,filename:dataset+'.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(upl.status,202);assert.equal(runNext(c.db,0),'succeeded');
  const upload_id=String(body(upl).upload_id);const p=c.service.previewUpload(token,tenant,upload_id,dataset,1);assert.equal(p.status,200);
  items.push({upload_id,mapping_id:dataset,version:1,preview_hash:String(body(p).preview_hash)});
 }
 assert.equal(c.service.promoteBatch(token,tenant,items).status,201);
 const before=c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n;
 const run=c.service.runProcurement(token,tenant,D);assert.equal(run.status,201,JSON.stringify(run.body));assert.equal(body(run).finding_count,name==='exception'?2:0);
 assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n,before);
 }
 c.db.close();
});
test('canonical corruption blocks evaluation rather than reporting no issues',()=>{
 const c=setup();c.db.prepare("UPDATE canonical_rows SET body='{}' WHERE tenant_id=? AND dataset='invoices'").run(A);
 const result=c.service.runProcurement(c.a,A,D);assert.equal(result.status,422);assert.equal(body(result).error,'CANONICAL_ROW_INVALID');
 assert.equal(c.db.prepare('SELECT count(*) n FROM reconciliation_runs').get()?.n,0);c.db.close();
});
test('issue IDs repeat across same scope but are isolated by tenant',()=>{
 const a=evaluateProcurement(input('exception'),A,D),again=evaluateProcurement(input('exception'),A,D),b=evaluateProcurement(input('exception'),B,D);
 assert.deepEqual(a,again);assert.notEqual(a.findings[0].issue_id,b.findings[0].issue_id);
});
