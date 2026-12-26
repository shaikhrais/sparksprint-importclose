import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {runNext} from '../src/ingestion.ts';
import {canonicalKey,SCHEMAS,type Dataset,type Row,type Packet} from '../src/contract.ts';
import {type CanonicalInput,type Finding} from '../src/rules/procurement.ts';
import {evaluateCostAudit,COST_AUDIT_VERSION,type LandedCost} from '../src/rules/cost-audit.ts';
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
const run=(i:CanonicalInput,tenant=A,date=D)=>evaluateCostAudit(i,tenant,date);
const cost=(i:CanonicalInput)=>run(i).outputs.landed_costs[0];
test('W08 independent oracle exact cost and accepted-unit rounding; all ten layers and nine total candidates',()=>{
 const r=run(input('exception'));assert.deepEqual(codes(r.findings),['AUD-01']);assert.equal(r.outputs.overall_candidate_count,oracle.exception.expected_issue_ids.length);assert.equal(r.outputs.prior_candidate_ids.length,8);
 const c=r.outputs.landed_costs[0];assert.equal(c.total_minor,String(oracle.exception.provisional_cost_minor));assert.equal(c.accepted_qty,'955');assert.equal(c.unit_cost_minor,'2420');assert.equal(c.state,'provisional');assert.equal(c.currency,'CAD');assert.ok(c.review_reasons.includes('POLICY_NOT_APPROVED'));assert.ok(c.review_reasons.includes('AMBIGUOUS_BROKER_FEE'));assert.equal(r.outputs.layer_summary.length,10);
 const clean=run(input(),B);assert.deepEqual(clean.findings,[]);assert.equal(clean.outputs.overall_candidate_count,0);const cc=clean.outputs.landed_costs[0];assert.equal(cc.total_minor,String(oracle.clean.provisional_cost_minor));assert.equal(cc.unit_cost_minor,'3312');assert.equal(cc.state,'reviewed_inputs');assert.ok(clean.coverage.every(c=>c.state==='evaluated_available_records'));
});
test('latest policy version controls tax and approval; ambiguous policy IDs block numeric output',()=>{
 const i=input();add(i,'cost_policies',i.cost_policies[0].data,{version:2,approved:false});let c=cost(i);assert.equal(c.policy?.version,'2');assert.equal(c.state,'provisional');
 add(i,'cost_policies',i.cost_policies[0].data,{policy_id:'OTHER'});c=cost(i);assert.equal(c.state,'blocked');assert.equal(c.total_minor,null);assert.ok(c.blocking_reasons.includes('AMBIGUOUS_POLICY'));
 i.cost_policies=[];assert.ok(cost(i).blocking_reasons.includes('NO_POLICY'));
});
test('unsupported allocation and unknown tax policy never produce unit cost',()=>{
 const i=input();replace(i,'cost_policies',0,{basis:'weight'});assert.equal(cost(i).unit_cost_minor,null);assert.ok(cost(i).blocking_reasons.includes('UNSUPPORTED_ALLOCATION_BASIS'));
 replace(i,'cost_policies',0,{basis:'accepted_units',tax_treatment:'unknown'});assert.ok(cost(i).blocking_reasons.includes('UNKNOWN_TAX_TREATMENT'));
});
test('recorded recoverable tax excluded; nonrecoverable scenario includes exact matched tax and requires source component',()=>{
 const i=input();add(i,'cost_components',i.cost_components[0].data,{component_id:'TAX',category:'tax',reference:'CAD-SAMPLE-002',minor:77250});
 let c=cost(i);assert.equal(c.total_minor,'1656000');assert.equal(c.components.find(x=>x.component_id==='TAX')?.disposition,'excluded');
 replace(i,'cost_policies',0,{tax_treatment:'nonrecoverable'});c=cost(i);assert.equal(c.total_minor,'1733250');assert.equal(c.unit_cost_minor,'3467');
 i.cost_components=i.cost_components.filter(r=>r.data.component_id!=='TAX');c=cost(i);assert.equal(c.total_minor,null);assert.ok(c.blocking_reasons.includes('NONRECOVERABLE_TAX_COMPONENT_MISSING'));
});
test('mixed currency or duplicate component reference blocks; do not add same costs twice',()=>{
 const i=input();replace(i,'cost_components',0,{currency:'USD'});assert.equal(cost(i).total_minor,null);assert.ok(cost(i).blocking_reasons.includes('MIXED_OR_UNAPPROVED_CURRENCY'));
 replace(i,'cost_components',0,{currency:'CAD'});add(i,'cost_components',i.cost_components[0].data,{component_id:'REPEAT'});assert.equal(cost(i).total_minor,null);assert.ok(cost(i).blocking_reasons.includes('DUPLICATE_COST_REFERENCE'));
 replace(i,'cost_components',i.cost_components.length-1,{review_status:'excluded'});const c=cost(i);assert.equal(c.total_minor,'1656000');assert.equal(c.state,'provisional');assert.ok(c.review_reasons.includes('RECORDED_SOURCE_COST_EXCLUDED'));
});
test('missing receipts, zero accepted units, split shipment without allocation and absent goods block',()=>{
 const i=input();i.receipts=[];assert.ok(cost(i).blocking_reasons.includes('RECEIPTS_UNAVAILABLE'));
 const j=input();replace(j,'receipts',0,{damaged_qty:500,accepted_qty:0});assert.ok(cost(j).blocking_reasons.includes('NO_ACCEPTED_UNITS'));
 const k=input();add(k,'shipments',k.shipments[0].data,{shipment_id:'SECOND'});assert.ok(run(k).outputs.landed_costs.every(c=>c.blocking_reasons.includes('SPLIT_SHIPMENT_ALLOCATION_UNAVAILABLE')));
 const l=input();l.cost_components=l.cost_components.filter(r=>r.data.category!=='goods');assert.ok(cost(l).blocking_reasons.includes('GOODS_COST_UNAVAILABLE'));
});
test('incomplete source matching keeps numerical component sum provisional; manual insurance records only',()=>{
 const i=input();replace(i,'cost_components',0,{minor:1490000});let c=cost(i);assert.equal(c.state,'provisional');assert.ok(c.review_reasons.includes('SOURCE_AMOUNT_DIFFERS'));assert.equal(c.total_minor,'1646000');
 replace(i,'cost_components',0,{reference:'UNMATCHED'});c=cost(i);assert.ok(c.review_reasons.includes('SOURCE_REFERENCE_UNMATCHED'));assert.ok(c.review_reasons.includes('SOURCE_COMPONENT_MISSING'));
 assert.equal(c.components.find(x=>x.category==='insurance')?.evidence.length,1);
});
test('BigInt sums and per-unit half-up rounding exact beyond JS safe integer',()=>{
 const i=input();const max=Number.MAX_SAFE_INTEGER;replace(i,'cost_components',0,{minor:max});replace(i,'cost_components',1,{minor:max});
 const c=cost(i),total=2n*BigInt(max)+45000n+6000n+15000n;assert.equal(c.total_minor,total.toString());assert.equal(c.unit_cost_minor,((2n*total+500n)/1000n).toString());
});
test('POD metadata and receipt status must corroborate, latest document version enforced',()=>{
 const i=input(),pod=i.documents.find(r=>r.data.document_kind==='signed_pod')!;
 add(i,'documents',pod.data,{record_version:2,evidence_status:'missing'});let r=run(i);assert.deepEqual(codes(r.findings),['AUD-01']);assert.equal(r.findings[0].observed.document_status,'missing');assert.equal(r.findings[0].evidence.filter(e=>e.dataset==='documents').length,1);
 replace(i,'receipts',0,{signed_pod:'unknown'});r=run(i);assert.equal(r.findings[0].observed.corroboration_status,'unknown');
});
test('inspection report and statement evidence checklist flags missing actual metadata and reference',()=>{
 const i=input();i.documents=i.documents.filter(r=>r.data.document_kind!=='inspection_report');let r=run(i);assert.deepEqual(codes(r.findings),['AUD-02']);
 replace(i,'postings',0,{reference:'OTHER'});replace(i,'postings',1,{reference:'OTHER'});r=run(i);assert.deepEqual(codes(r.findings),['AUD-02','AUD-03']);assert.equal(r.findings[1].observed.corroboration_status,'no_linked_completed_statement');
});
test('empty tenant not evaluated, scoped run and immutable output persisted with idempotent reuse',()=>{
 const c=setup(false);const a=c.service.runCostAudit(c.a,A,D,100);assert.equal(a.status,201);assert.equal(body(a).rule_version,COST_AUDIT_VERSION);assert.equal(body(a).rule_group,'cost_audit');
 const o=body(a).outputs as ReturnType<typeof evaluateCostAudit>['outputs'];assert.deepEqual(o.landed_costs,[]);assert.equal(o.layer_summary.length,10);assert.ok(o.layer_summary.every(r=>r.state==='not_evaluated'));
 const repeat=c.service.runCostAudit(c.analyst,A,D,101);assert.equal(repeat.status,200);assert.equal(body(repeat).run_id,body(a).run_id);assert.deepEqual(body(repeat).outputs,o);
 assert.equal(c.service.runCostAudit(c.b,A,D).status,403);assert.equal(c.service.runCostAudit('bad',A,D).status,401);assert.equal(c.service.runCostAudit(c.service.issueFixtureSession('FINANCE'),A,D).status,403);assert.equal(c.service.getReconciliationRun(c.b,B,String(body(a).run_id)).status,404);assert.equal(c.service.runCostAudit(c.a,A,'2026-02-30').status,400);
 assert.throws(()=>c.db.exec("UPDATE reconciliation_runs SET outputs_json='{}'"));c.db.close();
});
test('existing v4 run survives v5 migration; previous report shape unchanged, output appended on new W08 run',()=>{
 const dir=mkdtempSync(join(tmpdir(),'importclose-w08-'));const path=join(dir,'local.sqlite');
 try{
  const old=new DatabaseSync(path);old.exec('PRAGMA foreign_keys=ON');
  for(const [index,file] of ['0001_foundation.sql','0002_ingestion.sql','0003_mapping.sql','0004_reconciliation.sql'].entries()){old.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));old.exec('PRAGMA user_version='+(index+1));}
  loadFixtures(old);
  old.prepare('INSERT INTO reconciliation_runs VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(A,'OLD-RUN','procurement','procurement-1.0.0',D,'a'.repeat(64),'[]','[]','ALICE',100,0);old.close();
  const db=openLocal(path),service=createLocalService(db),token=service.issueFixtureSession('ALICE');assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,16);
  const prev=service.getReconciliationRun(token,A,'OLD-RUN');assert.equal(prev.status,200);assert.equal(body(prev).outputs,undefined);
  assert.equal(service.runCostAudit(token,A,D).status,201);assert.equal(db.prepare("SELECT count(*) n FROM reconciliation_runs").get()?.n,2);db.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('approved cost component correction refreshes W08 only; previous numerical report immutable',()=>{
 const c=setup();const first=c.service.runCostAudit(c.a,A,D,100);assert.equal(first.status,201);
 const op=c.service.runOperations(c.a,A,D,100);assert.equal(op.status,201);
 const dataset='cost_components',headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:'COST-FIXTURE',expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};assert.equal(c.service.approveMapping(c.a,A,spec).status,201);
 const bytes=Buffer.from(headers.join(',')+'\nCOST-3,IC-2611-001,insurance,INSURANCE-001,CAD,7000,approved\n');
 const up=c.service.upload(c.a,A,{dataset,filename:'cost.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(up.status,202);assert.equal(runNext(c.db,0),'succeeded');
 const upload_id=String(body(up).upload_id),p=c.service.previewUpload(c.a,A,upload_id,'COST-FIXTURE',1);assert.equal(p.status,200);assert.equal(c.service.promoteBatch(c.a,A,[{upload_id,mapping_id:'COST-FIXTURE',version:1,preview_hash:String(body(p).preview_hash)}]).status,201);
 const next=c.service.runCostAudit(c.a,A,D,200);assert.equal(next.status,201);assert.notEqual(body(next).snapshot_sha,body(first).snapshot_sha);
 const costs=(r:{body:unknown})=>(body(r).outputs as {landed_costs:LandedCost[]}).landed_costs;
 assert.equal(costs(next)[0].total_minor,'2310000');assert.equal(costs(c.service.getReconciliationRun(c.a,A,String(body(first).run_id)))[0].total_minor,'2311000');assert.equal(body(c.service.runOperations(c.a,A,D,200)).run_id,body(op).run_id);c.db.close();
});
test('all 32 original CSV fixture inputs flow through mapping and promotion to consolidated ten-layer results',()=>{
 const c=setup(false);
 for(const [tenant,token,name] of [[A,c.a,'exception'],[B,c.b,'clean']]){
  const items:Selection[]=[];
  for(const dataset of Object.keys(SCHEMAS) as Dataset[]){
   const headers=Object.keys(SCHEMAS[dataset]),spec:MappingSpec={mapping_id:dataset,expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};assert.equal(c.service.approveMapping(token,tenant,spec).status,201);
   const bytes=readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url));const up=c.service.upload(token,tenant,{dataset,filename:dataset+'.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(up.status,202);assert.equal(runNext(c.db,0),'succeeded');const upload_id=String(body(up).upload_id),p=c.service.previewUpload(token,tenant,upload_id,dataset,1);assert.equal(p.status,200);items.push({upload_id,mapping_id:dataset,version:1,preview_hash:String(body(p).preview_hash)});
  }
  assert.equal(c.service.promoteBatch(token,tenant,items).status,201);const before=c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n;
  const r=c.service.runCostAudit(token,tenant,D);assert.equal(r.status,201);const o=body(r).outputs as ReturnType<typeof evaluateCostAudit>['outputs'];
  assert.equal(o.overall_candidate_count,name==='exception'?9:0);assert.equal(o.landed_costs[0].total_minor,String(oracle[name].provisional_cost_minor));assert.equal(o.layer_summary.length,10);
  for(const e of o.landed_costs[0].evidence)assert.ok(c.db.prepare('SELECT 1 FROM source_files WHERE tenant_id=? AND id=? AND sha256=?').get(tenant,e.source_id,e.source_sha256));
  assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n,before);
 }
 c.db.close();
});
test('deterministic audit IDs and output, corrupted canonical evidence blocks run',()=>{
 const a=run(input('exception'));assert.deepEqual(a,run(input('exception')));assert.notEqual(a.findings[0].issue_id,run(input('exception'),B).findings[0].issue_id);
 const c=setup();c.db.prepare("UPDATE canonical_rows SET body='{}' WHERE tenant_id=? AND dataset='cost_components'").run(A);assert.equal(c.service.runCostAudit(c.a,A,D).status,422);assert.equal(c.db.prepare('SELECT count(*) n FROM reconciliation_runs').get()?.n,0);c.db.close();
});
