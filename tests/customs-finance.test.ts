import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openLocal,loadFixtures,createLocalService} from '../src/store.ts';
import {runNext} from '../src/ingestion.ts';
import {canonicalKey,SCHEMAS,type Dataset,type Row,type Packet} from '../src/contract.ts';
import {type CanonicalInput,type Finding} from '../src/rules/procurement.ts';
import {evaluateCustomsFinance,CUSTOMS_FINANCE_VERSION} from '../src/rules/customs-finance.ts';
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
const run=(i:CanonicalInput,tenant=A,date=D)=>evaluateCustomsFinance(i,tenant,date);
test('W07 exception oracle: missing origin, duplicate fee and ledger mismatch; clean zero',()=>{
 const r=run(input('exception'));assert.deepEqual(codes(r.findings),oracle.exception.expected_issue_ids.filter((x:string)=>['CUS-01','FIN-01','FIN-02'].includes(x)).sort());
 const ledger=r.findings.find(f=>f.rule_code==='FIN-01')!,fee=r.findings.find(f=>f.rule_code==='FIN-02')!;
 assert.equal(ledger.observed.computed_closing_minor,String(oracle.exception.statement_computed_closing_minor));assert.equal(ledger.observed.ledger_closing_minor,String(oracle.exception.ledger_closing_minor));assert.equal(ledger.observed.statement_arithmetic_matches,'true');assert.equal(ledger.nominal,undefined);
 assert.equal(fee.nominal?.minor_units,String(oracle.exception.duplicate_fee_minor));assert.equal(fee.nominal?.currency,'CAD');assert.equal(fee.evidence.filter(e=>e.dataset==='broker_lines').length,2);
 const clean=run(input(),B);assert.deepEqual(clean.findings,[]);assert.ok(clean.coverage.every(c=>c.state==='evaluated_available_records'));
});
test('latest declaration and document versions determine origin and CAD metadata; older record not used',()=>{
 const i=input();add(i,'customs',i.customs[0].data,{cad_version:2,origin_evidence:'missing'});
 const doc=i.documents.find(r=>r.data.document_kind==='origin_evidence')!;
 add(i,'documents',doc.data,{record_version:2,evidence_status:'unknown'});
 const r=run(i);assert.deepEqual(codes(r.findings),['CUS-01']);assert.equal(r.findings[0].observed.cad_version,'2');assert.equal(r.findings[0].observed.document_status,'unknown');assert.equal(r.findings[0].evidence.filter(e=>e.dataset==='customs').length,1);
 i.documents=i.documents.filter(r=>r.data.document_kind!=='cad');assert.deepEqual(codes(run(i).findings),['CUS-01','CUS-04']);
});
test('missing declaration after recorded arrival and unequal quantity; multi-declaration allocation is unknown',()=>{
 const i=input();i.customs=[];i.broker_lines=[];assert.ok(codes(run(i).findings).includes('CUS-02'));
 replace(i,'shipments',0,{actual_arrival:null});assert.ok(!codes(run(i).findings).includes('CUS-02'));
 const j=input();replace(j,'customs',0,{declared_qty:499});assert.equal(run(j).findings[0].rule_code,'CUS-03');assert.equal(run(j).findings[0].observed.declared_qty,'499');
 add(j,'customs',j.customs[0].data,{cad_id:'CAD-SPLIT',declared_qty:1,duty_minor:0,tax_minor:0});const f=run(j).findings.find(f=>f.rule_code==='CUS-03')!;assert.equal(f.observed.declaration_records,'2');assert.equal(f.observed.declared_qty,undefined);
});
test('broker fee repetition only within declaration/currency; conflicting amount yields no nominal',()=>{
 const i=input(),fee=i.broker_lines.find(r=>r.data.kind==='service_fee')!;
 add(i,'broker_lines',fee.data,{row_id:'NEW-FEE',broker_invoice:'BRINV-OTHER'});
 let f=run(i).findings.find(f=>f.rule_code==='FIN-02')!;assert.equal(f.nominal?.minor_units,'15000');
 replace(i,'broker_lines',i.broker_lines.length-1,{amount_minor:16000});f=run(i).findings.find(f=>f.rule_code==='FIN-02')!;assert.equal(f.nominal,undefined);assert.equal(f.observed.identical_service_amounts,'false');
 replace(i,'broker_lines',i.broker_lines.length-1,{currency:'USD'});const r=run(i);assert.ok(!codes(r.findings).includes('FIN-02'));assert.ok(codes(r.findings).includes('FIN-06'));
});
test('repeated duty-only rows are not service fee duplicates; compare pass-through with latest declaration',()=>{
 const i=input();add(i,'broker_lines',i.broker_lines[0].data,{row_id:'DUTY-REPEAT'});const r=run(i);assert.deepEqual(codes(r.findings),['FIN-06']);assert.equal(r.findings[0].observed.recorded_minor,'90000');
 const j=input();j.broker_lines=j.broker_lines.filter(r=>r.data.kind!=='tax_pass_through');const f=run(j).findings.find(f=>f.rule_code==='FIN-06')!;assert.equal(f.observed.recorded_minor,'unknown');
});
test('signed statement arithmetic, out-of-period postings and independent ledger comparison',()=>{
 const i=input();replace(i,'statements',0,{opening_minor:-100});
 let r=run(i);assert.deepEqual(codes(r.findings),['FIN-03']);assert.equal(r.findings[0].observed.computed_closing_minor,'-100');
 replace(i,'ledger',0,{closing_minor:200});r=run(i);assert.deepEqual(codes(r.findings),['FIN-01','FIN-03']);assert.equal(r.findings[0].observed.statement_arithmetic_matches,'false');assert.equal(r.findings[0].nominal,undefined);
 replace(i,'postings',0,{posting_date:'2026-12-01'});r=run(i);assert.ok(codes(r.findings).includes('FIN-08'));assert.equal(r.findings.find(f=>f.rule_code==='FIN-03')?.observed.computed_closing_minor,'-45100');
});
test('ledger account, currency and exact period end required; duplicate ledger candidates not silently selected',()=>{
 const i=input();replace(i,'ledger',0,{currency:'USD'});let r=run(i);assert.deepEqual(codes(r.findings),['FIN-04','FIN-10']);assert.ok(!codes(r.findings).includes('FIN-01'));
 replace(i,'ledger',0,{currency:'CAD'});add(i,'ledger',i.ledger[0].data,{ledger_id:'GL-OTHER',closing_minor:100});r=run(i);assert.deepEqual(codes(r.findings),['FIN-04']);assert.equal(r.findings[0].observed.ledger_records,'2');
});
test('exact reference and account/currency/period payment matching with split bank rows; unknown unmatched',()=>{
 const i=input();replace(i,'payments',0,{amount_minor:100000});add(i,'payments',i.payments[0].data,{payment_id:'BANK-PART',amount_minor:22250});
 assert.equal(run(i).findings.length,0);
 replace(i,'payments',1,{reference:'OTHER'});let r=run(i);const fs=r.findings.filter(f=>f.rule_code==='FIN-05');assert.equal(fs.length,2);assert.ok(fs.some(f=>f.observed.posted_minor==='unknown'));
 replace(i,'payments',1,{reference:'BANK-PAY-1',currency:'USD'});r=run(i);assert.ok(codes(r.findings).includes('FIN-10'));assert.equal(r.findings.find(f=>f.rule_code==='FIN-05')?.observed.bank_minor,'100000');
});
test('CAD reference/account/currency scoped charges; missing reference not assumed zero',()=>{
 const i=input();replace(i,'postings',0,{reference:'UNRELATED'});let f=run(i).findings.find(f=>f.rule_code==='FIN-07')!;assert.equal(f.observed.posted_charge_minor,'77250');assert.equal(f.nominal,undefined);
 replace(i,'postings',1,{reference:'UNRELATED'});f=run(i).findings.find(f=>f.rule_code==='FIN-07')!;assert.equal(f.observed.posted_charge_minor,'unknown');
});
test('overlapping closed statements withhold cross-statement comparisons and future periods excluded',()=>{
 const i=input();add(i,'statements',i.statements[0].data,{statement_id:'SECOND',period_start:'2026-11-15'});
 let r=run(i);assert.ok(codes(r.findings).includes('FIN-09'));assert.ok(!codes(r.findings).includes('FIN-01'));assert.ok(!codes(r.findings).includes('FIN-04'));assert.ok(!codes(r.findings).includes('FIN-05'));
 r=run(input(),A,'2026-11-25');assert.ok(!codes(r.findings).includes('FIN-01'));assert.ok(!codes(r.findings).includes('FIN-05'));assert.ok(!codes(r.findings).includes('FIN-10'));assert.equal(r.coverage[1].state,'incomplete');
});
test('BigInt statement arithmetic on large safe source rows remains exact',()=>{
 const i=input(),max=Number.MAX_SAFE_INTEGER;replace(i,'statements',0,{opening_minor:max});replace(i,'postings',0,{signed_minor:max});
 const f=run(i).findings.find(f=>f.rule_code==='FIN-03')!;assert.equal(f.observed.computed_closing_minor,(BigInt(max)*2n+77250n-122250n).toString());
});
test('empty tenant not evaluated, group-specific run history and tenant/role authorization',()=>{
 const c=setup(false);const first=c.service.runCustomsFinance(c.a,A,D,100);assert.equal(first.status,201);assert.equal(body(first).rule_version,CUSTOMS_FINANCE_VERSION);assert.equal(body(first).rule_group,'customs_finance');assert.ok((body(first).coverage as {state:string}[]).every(r=>r.state==='not_evaluated'));
 const retry=c.service.runCustomsFinance(c.analyst,A,D,101);assert.equal(retry.status,200);assert.equal(body(retry).run_id,body(first).run_id);
 assert.notEqual(body(c.service.runOperations(c.a,A,D)).run_id,body(first).run_id);
 assert.equal(c.service.runCustomsFinance(c.b,A,D).status,403);assert.equal(c.service.runCustomsFinance('bad',A,D).status,401);assert.equal(c.service.runCustomsFinance(c.service.issueFixtureSession('WAREHOUSE'),A,D).status,403);assert.equal(c.service.runCustomsFinance(c.a,A,'2026-02-30').status,400);assert.equal(c.service.getReconciliationRun(c.b,B,String(body(first).run_id)).status,404);c.db.close();
});
test('approved ledger correction changes finance snapshot only and preserves old run',()=>{
 const c=setup();const first=c.service.runCustomsFinance(c.a,A,D,100);assert.equal(first.status,201);assert.equal(body(first).finding_count,3);
 const op=c.service.runOperations(c.a,A,D,100);assert.equal(op.status,201);
 const dataset='ledger',headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:'GL-FIXTURE',expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};assert.equal(c.service.approveMapping(c.a,A,spec).status,201);
 const bytes=Buffer.from(headers.join(',')+'\nGL-1,FICT-RM-01,2026-11-30,CAD,-20000\n');
 const upload=c.service.upload(c.a,A,{dataset,filename:'ledger.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(upload.status,202);assert.equal(runNext(c.db,0),'succeeded');
 const upload_id=String(body(upload).upload_id),preview=c.service.previewUpload(c.a,A,upload_id,'GL-FIXTURE',1);assert.equal(preview.status,200);assert.equal(c.service.promoteBatch(c.a,A,[{upload_id,mapping_id:'GL-FIXTURE',version:1,preview_hash:String(body(preview).preview_hash)}]).status,201);
 const next=c.service.runCustomsFinance(c.a,A,D,200);assert.equal(next.status,201);assert.equal(body(next).finding_count,2);assert.notEqual(body(next).snapshot_sha,body(first).snapshot_sha);
 assert.equal(body(c.service.getReconciliationRun(c.a,A,String(body(first).run_id))).finding_count,3);assert.equal(body(c.service.runOperations(c.a,A,D,200)).run_id,body(op).run_id);
 assert.throws(()=>c.db.exec('DELETE FROM reconciliation_runs'));assert.throws(()=>c.db.exec("UPDATE reconciliation_findings SET severity='review'"));c.db.close();
});
test('end-to-end 32 independent CSV inputs across both tenants preserve source digests and canonical rows',()=>{
 const c=setup(false);
 for(const [tenant,token,name] of [[A,c.a,'exception'],[B,c.b,'clean']]){
  const items:Selection[]=[];
  for(const dataset of Object.keys(SCHEMAS) as Dataset[]){
   const headers=Object.keys(SCHEMAS[dataset]);const spec:MappingSpec={mapping_id:dataset,expected_version:0,dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};assert.equal(c.service.approveMapping(token,tenant,spec).status,201);
   const bytes=readFileSync(new URL('../fixtures/'+name+'/'+dataset+'.csv',import.meta.url));const up=c.service.upload(token,tenant,{dataset,filename:dataset+'.csv',mime:'text/csv',fixture_only:true,bytes},0);assert.equal(up.status,202);assert.equal(runNext(c.db,0),'succeeded');const upload_id=String(body(up).upload_id),preview=c.service.previewUpload(token,tenant,upload_id,dataset,1);assert.equal(preview.status,200);items.push({upload_id,mapping_id:dataset,version:1,preview_hash:String(body(preview).preview_hash)});
  }
  assert.equal(c.service.promoteBatch(token,tenant,items).status,201);const before=c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n;
  const r=c.service.runCustomsFinance(token,tenant,D);assert.equal(r.status,201);assert.equal(body(r).finding_count,name==='exception'?3:0);
  for(const f of body(r).findings as Finding[])for(const e of f.evidence){assert.ok(e.source_row>0);assert.ok(c.db.prepare('SELECT 1 FROM source_files WHERE tenant_id=? AND id=? AND sha256=?').get(tenant,e.source_id,e.source_sha256))}
  assert.equal(c.db.prepare('SELECT count(*) n FROM canonical_rows WHERE tenant_id=?').get(tenant)?.n,before);
 }
 c.db.close();
});
test('deterministic tenant-scoped IDs, corrupt canonical evidence blocks evaluation',()=>{
 const a=run(input('exception'));assert.deepEqual(a,run(input('exception')));assert.notEqual(a.findings[0].issue_id,run(input('exception'),B).findings[0].issue_id);
 const c=setup();c.db.prepare("UPDATE canonical_rows SET body='{}' WHERE tenant_id=? AND dataset='ledger'").run(A);assert.equal(c.service.runCustomsFinance(c.a,A,D).status,422);assert.equal(c.db.prepare('SELECT count(*) n FROM reconciliation_runs').get()?.n,0);c.db.close();
});
