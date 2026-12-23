import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {runNext} from '../src/ingestion.ts';
import {canonicalKey,SCHEMAS,type Dataset,type Row,type Packet} from '../src/contract.ts';
import {type CanonicalInput,type Finding} from '../src/rules/procurement.ts';
import {evaluateOperations,OPERATIONS_VERSION} from '../src/rules/operations.ts';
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
test('W06 independent exception oracle and clean acceptance, exact nominal Canadian cents',()=>{
 const ex=evaluateOperations(input('exception'),A,D),clean=evaluateOperations(input(),B,D);
 assert.deepEqual(codes(ex.findings),oracle.exception.expected_issue_ids.filter((c:string)=>['QC-01','FRT-01','WH-01'].includes(c)).sort());
 const qc=ex.findings.find(f=>f.rule_code==='QC-01')!,fr=ex.findings.find(f=>f.rule_code==='FRT-01')!,wh=ex.findings.find(f=>f.rule_code==='WH-01')!;
 assert.equal(qc.nominal?.minor_units,String(oracle.exception.nominal_damage_minor));
 assert.equal(fr.nominal?.minor_units,String(oracle.exception.unapproved_freight_minor));
 assert.equal(wh.observed.short_qty,String(oracle.exception.shipment_short_qty));assert.equal(wh.nominal,undefined);
 assert.equal(qc.nominal?.currency,'CAD');assert.equal(qc.observed.accepted_qty,'955');assert.equal(qc.observed.damaged_qty,'15');
 assert.deepEqual(new Set(qc.evidence.map(e=>e.dataset)),new Set(['receipts','shipments','purchase_orders']));
 assert.deepEqual(clean.findings,[]);assert.ok(clean.coverage.every(c=>c.state==='evaluated_available_records'));
});
test('exact sample threshold is inclusive; excess flags contradiction but does not extrapolate',()=>{
 const i=input();replace(i,'inspections',0,{sample_qty:100,defect_qty:5,threshold:'0.05'});assert.equal(evaluateOperations(i,A,D).findings.length,0);
 replace(i,'inspections',0,{defect_qty:6});const r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['QC-02']);assert.equal(r.findings[0].nominal,undefined);assert.equal(r.findings[0].observed.exceeds_threshold,'true');assert.equal(r.coverage[0].state,'incomplete');
});
test('exact large sample ratios stay precise; reported failure below threshold still needs review',()=>{
 const i=input();replace(i,'inspections',0,{sample_qty:9007199254740990,defect_qty:4503599627370495,threshold:'0.5'});
 assert.equal(evaluateOperations(i,A,D).findings.length,0);
 replace(i,'inspections',0,{defect_qty:4503599627370496});assert.equal(evaluateOperations(i,A,D).findings[0].rule_code,'QC-02');
 replace(i,'inspections',0,{defect_qty:0,result:'fail'});const f=evaluateOperations(i,A,D).findings[0];assert.equal(f.rule_code,'QC-02');assert.equal(f.observed.exceeds_threshold,'false');
});
test('zero sample, pending, unknown and out-of-range policy remain incomplete',()=>{
 for(const changes of [{sample_qty:0,defect_qty:0},{result:'pending'},{result:'unknown'},{threshold:'1.000001'},{threshold:'5'}]){
  const i=input();replace(i,'inspections',0,changes);const r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['QC-03']);assert.equal(r.coverage[0].state,'incomplete');
 }
 const i=input();i.inspections=[];assert.deepEqual(codes(evaluateOperations(i,A,D).findings),['QC-03']);
});
test('freight extras only flagged without recorded approval; no implicit currency conversion',()=>{
 const i=input();replace(i,'freight',0,{actual_minor:100000,extra_approval:'approved'});
 assert.equal(evaluateOperations(i,A,D).findings.length,0);
 replace(i,'freight',0,{extra_approval:'unknown',currency:'USD'});
 add(i,'freight',i.freight[0].data,{freight_id:'FRT-SECOND',actual_minor:95000,extra_approval:'not_applicable',currency:'CAD'});
 const r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['FRT-01','FRT-01']);
 assert.deepEqual(new Set(r.findings.map(f=>f.nominal?.currency)),new Set(['USD','CAD']));
 assert.equal(r.coverage[1].state,'incomplete');assert.equal(r.findings[0].nominal?.minor_units,'10000');
});
test('no freight evidence is unknown; lower actual or equal charge no surcharge candidate',()=>{
 const i=input();replace(i,'freight',0,{actual_minor:80000,extra_approval:'unknown'});assert.equal(evaluateOperations(i,A,D).findings.length,0);
 i.freight=[];const r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['FRT-03']);assert.equal(r.findings[0].nominal,undefined);
});
test('multiple disjoint receipt rows aggregate; damage separate from shipping shortage',()=>{
 const i=input();replace(i,'receipts',0,{received_qty:300,damaged_qty:5,accepted_qty:295});
 add(i,'receipts',i.receipts[0].data,{receipt_id:'GRN-SECOND',received_qty:200,damaged_qty:3,accepted_qty:197});
 let r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['QC-01']);assert.equal(r.findings[0].observed.damaged_qty,'8');assert.equal(r.findings[0].nominal?.minor_units,'24000');assert.equal(r.findings[0].evidence.filter(e=>e.dataset==='receipts').length,2);
 replace(i,'receipts',1,{received_qty:180,accepted_qty:177});r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['QC-01','WH-01']);assert.equal(r.findings[1].observed.short_qty,'20');
 replace(i,'receipts',1,{received_qty:220,accepted_qty:217});r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['QC-01','WH-02']);assert.equal(r.findings[1].observed.excess_qty,'20');
});
test('missing receipts after reported arrival unknown, in transit does not assert shortage',()=>{
 const i=input();i.receipts=[];let r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['WH-03']);assert.equal(r.findings[0].observed.received_qty,'unknown');
 replace(i,'shipments',0,{actual_arrival:null,eta:'2026-12-24'});r=evaluateOperations(i,A,D);assert.equal(r.findings.length,0);assert.equal(r.coverage[2].state,'incomplete');
 replace(i,'shipments',0,{eta:'2026-12-22'});r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['LOG-01']);
 replace(i,'shipments',0,{actual_arrival:'2026-12-24'});r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['LOG-01']);
});
test('packed versus shipped mismatch is candidate only; historical late arrival alone is not a finding',()=>{
 const i=input();replace(i,'shipments',0,{actual_arrival:'2026-11-21'});assert.equal(evaluateOperations(i,A,D).findings.length,0);
 replace(i,'shipments',0,{packed_qty:510});const r=evaluateOperations(i,A,D);assert.deepEqual(codes(r.findings),['FRT-02']);assert.equal(r.findings[0].nominal,undefined);
});
test('large recorded damage quantities use BigInt beyond JS safe integer; no unsupported nominal if PO unavailable',()=>{
 const i=input(),max=Number.MAX_SAFE_INTEGER;
 replace(i,'receipts',0,{received_qty:max,damaged_qty:max,accepted_qty:0});replace(i,'purchase_orders',0,{unit_minor:max});
 const f=evaluateOperations(i,A,D).findings.find(x=>x.rule_code==='QC-01')!;assert.equal(f.nominal?.minor_units,(BigInt(max)*BigInt(max)).toString());
 i.purchase_orders=[];assert.equal(evaluateOperations(i,A,D).findings.find(x=>x.rule_code==='QC-01')?.nominal,undefined);
});
test('empty tenant is not evaluated; authorized operations run is group-specific and idempotent',()=>{
 const c=setup(false);const op=c.service.runOperations(c.a,A,D,100);assert.equal(op.status,201);assert.equal(body(op).rule_version,OPERATIONS_VERSION);assert.equal(body(op).rule_group,'operations');assert.ok((body(op).coverage as {state:string}[]).every(x=>x.state==='not_evaluated'));
 const p=c.service.runProcurement(c.a,A,D,100);assert.equal(p.status,201);assert.notEqual(body(p).run_id,body(op).run_id);
 const repeat=c.service.runOperations(c.analyst,A,D,101);assert.equal(repeat.status,200);assert.equal(body(repeat).run_id,body(op).run_id);assert.equal(body(repeat).duplicate,true);
 assert.equal(c.service.runOperations(c.b,A,D).status,403);assert.equal(c.service.runOperations('bad',A,D).status,401);assert.equal(c.service.runOperations(c.service.issueFixtureSession('WAREHOUSE'),A,D).status,403);
 assert.equal(c.service.runOperations(c.a,A,'2026-02-30').status,400);assert.equal(c.service.getReconciliationRun(c.b,B,String(body(op).run_id)).status,404);c.db.close();
});
test('W04 correction creates new operations snapshot without modifying immutable history or unrelated procurement run',()=>{
 const c=setup();const first=c.service.runOperations(c.a,A,D,100);assert.equal(first.status,201);assert.equal(body(first).finding_count,3);
 const procure=c.service.runProcurement(c.a,A,D,100);assert.equal(procure.status,201);
 const dataset='freight',headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:'FREIGHT-FIXTURE',expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};
 assert.equal(c.service.approveMapping(c.a,A,spec).status,201);
 const bytes=Buffer.from(headers.join(',')+'\nFRT-001,IC-2611-001,150000,185000,CAD,approved\n');
 const upload=c.service.upload(c.a,A,{dataset,filename:'freight.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(upload.status,202);assert.equal(runNext(c.db,0),'succeeded');
 const upload_id=String(body(upload).upload_id),preview=c.service.previewUpload(c.a,A,upload_id,'FREIGHT-FIXTURE',1);assert.equal(preview.status,200);
 assert.equal(c.service.promoteBatch(c.a,A,[{upload_id,mapping_id:'FREIGHT-FIXTURE',version:1,preview_hash:String(body(preview).preview_hash)}]).status,201);
 const second=c.service.runOperations(c.a,A,D,200);assert.equal(second.status,201);assert.equal(body(second).finding_count,2);assert.notEqual(body(second).snapshot_sha,body(first).snapshot_sha);
 const prev=c.service.getReconciliationRun(c.a,A,String(body(first).run_id));assert.equal(body(prev).finding_count,3);
 const again=c.service.runProcurement(c.a,A,D,200);assert.equal(again.status,200);assert.equal(body(again).run_id,body(procure).run_id);
 assert.throws(()=>c.db.exec('DELETE FROM reconciliation_runs'));assert.throws(()=>c.db.exec("UPDATE reconciliation_findings SET severity='review'"));c.db.close();
});
test('full synthetic independent upload, mapping and promotion feeds operations for both tenants; lineage preserved',()=>{
 const c=setup(false);
 for(const [tenant,token,name] of [[A,c.a,'exception'],[B,c.b,'clean']]){
  const items:Selection[]=[];
  for(const dataset of Object.keys(SCHEMAS) as Dataset[]){
   const headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:dataset,expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};assert.equal(c.service.approveMapping(token,tenant,spec).status,201);
   const bytes=readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url));
   const upl=c.service.upload(token,tenant,{dataset,filename:dataset+'.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(upl.status,202);assert.equal(runNext(c.db,0),'succeeded');
   const upload_id=String(body(upl).upload_id),p=c.service.previewUpload(token,tenant,upload_id,dataset,1);assert.equal(p.status,200);
   items.push({upload_id,mapping_id:dataset,version:1,preview_hash:String(body(p).preview_hash)});
  }
  assert.equal(c.service.promoteBatch(token,tenant,items).status,201);
  const before=c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n;
  const run=c.service.runOperations(token,tenant,D);assert.equal(run.status,201,JSON.stringify(run.body));assert.equal(body(run).finding_count,name==='exception'?3:0);
  for(const f of body(run).findings as Finding[])for(const e of f.evidence){assert.equal(e.source_sha256.length,64);assert.ok(e.source_row>0);assert.ok(c.db.prepare('SELECT 1 FROM source_files WHERE tenant_id=? AND id=? AND sha256=?').get(tenant,e.source_id,e.source_sha256))}
  assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n,before);
 }
 c.db.close();
});
test('canonical corruption blocks operations rather than silently empty success; deterministic IDs scoped by tenant',()=>{
 const a=evaluateOperations(input('exception'),A,D),b=evaluateOperations(input('exception'),B,D);assert.deepEqual(a,evaluateOperations(input('exception'),A,D));assert.notEqual(a.findings[0].issue_id,b.findings[0].issue_id);
 const c=setup();c.db.prepare("UPDATE canonical_rows SET body='{}' WHERE tenant_id=? AND dataset='receipts'").run(A);
 assert.equal(c.service.runOperations(c.a,A,D).status,422);assert.equal(c.db.prepare('SELECT count(*) n FROM reconciliation_runs').get()?.n,0);c.db.close();
});
