import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SCHEMAS,LAYERS,DATASET_LAYERS,validatePacket,validateRow,tenantKey,validCell,type Packet,type Row} from '../src/contract.ts';
const load=(name:string)=>JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8')) as Packet;
const oracle=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
test('all 10 layers covered by source contracts',()=>assert.deepEqual(new Set(Object.values(DATASET_LAYERS).flat()),new Set(LAYERS.map(l=>l[0]))));
test('both synthetic packets structurally valid',()=>{for(const n of ['exception','clean'])assert.deepEqual(validatePacket(load(n)),[])});
test('unexpected fields, blanks and invalid decimals rejected',()=>{const r=load('exception').datasets.invoices[0];assert.ok(validateRow('invoices',{...r,unit_minor:null}).length);assert.ok(validateRow('invoices',{...r,unit_minor:12.5}).length);assert.ok(validateRow('invoices',{...r,extra:'foo'}).length);assert.ok(validateRow('invoices',{...r,currency:''}).length)});
test('receipt disposition arithmetic enforced',()=>{const r=load('exception').datasets.receipts[0];assert.ok(validateRow('receipts',{...r,accepted_qty:970}).includes('receipt disposition does not reconcile'))});
test('invoice amount arithmetic enforced',()=>{const r=load('exception').datasets.invoices[0];assert.ok(validateRow('invoices',{...r,line_minor:1}).includes('invoice line arithmetic differs'))});
test('unknown document status rejected',()=>{const r=load('exception').datasets.documents[0];assert.ok(validateRow('documents',{...r,evidence_status:'definitely_certified'}).length)});
test('orphan reference rejected within tenant',()=>{const p=load('exception');p.datasets.receipts[0].shipment_id='IC-2611-002';assert.ok(validatePacket(p).some(e=>e.includes('missing shipments')))});
test('same local primary key can belong to two tenants',()=>assert.notEqual(tenantKey('TENANT-DEMO-A','ledger','GL-1'),tenantKey('TENANT-DEMO-B','ledger','GL-1')));
test('duplicate primary rows blocked but duplicate business fee retained for review',()=>{const p=load('exception');assert.equal(p.datasets.broker_lines.filter(r=>r.fee_ref==='CAD-SAMPLE-001-FEE').length,2);assert.deepEqual(validatePacket(p),[]);p.datasets.broker_lines.push({...p.datasets.broker_lines[0]});assert.ok(validatePacket(p).some(e=>e.includes('duplicate primary key')))});
test('signed financial postings use defined sign and exact safe minor units',()=>{const p=load('exception');assert.ok(validateRow('postings',{...p.datasets.postings[2],signed_minor:1}).length);assert.equal(validCell('signed',Number.MAX_SAFE_INTEGER+1),false);assert.equal(validCell('money',-10),false)});
test('dates reject rollover and locale ambiguity',()=>{assert.equal(validCell('date','2026-02-30'),false);assert.equal(validCell('date','11/12/2026'),false)});
test('non-synthetic or wrong-version envelope rejected',()=>{const p=load('clean');assert.ok(validatePacket({...p,fixture_only:false} as unknown as Packet).length);assert.ok(validatePacket({...p,schema_version:'2.0'}).length)});
test('statement control totals and receipt/landed cost oracle verified against independent sources',()=>{
 for(const n of ['exception','clean']){
 const p=load(n),e=oracle[n];const s=p.datasets.statements[0];const computed=Number(s.opening_minor)+p.datasets.postings.reduce((a,r)=>a+Number(r.signed_minor),0);
 assert.equal(computed,e.statement_computed_closing_minor);assert.equal(computed,s.closing_minor);assert.equal(p.datasets.ledger[0].closing_minor,e.ledger_closing_minor);
 assert.equal(p.datasets.receipts[0].accepted_qty,e.accepted);assert.equal(p.datasets.cost_components.reduce((a,r)=>a+Number(r.minor),0),e.provisional_cost_minor);
 assert.equal(Number(p.datasets.invoices[0].invoiced_qty),e.invoiced);
 }
});
test('all declared data sets present in both samples',()=>{for(const n of ['exception','clean'])assert.deepEqual(Object.keys(load(n).datasets).sort(),Object.keys(SCHEMAS).sort())});
test('quantity exception oracle checked from different source records',()=>{
 const p=load('exception'), e=oracle.exception;
 assert.equal(Number(p.datasets.invoices[0].invoiced_qty)-Number(p.datasets.shipments[0].shipped_qty),e.invoice_excess_over_shipped_qty);
 assert.equal(Number(p.datasets.shipments[0].shipped_qty)-Number(p.datasets.receipts[0].received_qty),e.shipment_short_qty);
 assert.equal(Number(p.datasets.receipts[0].damaged_qty)*Number(p.datasets.purchase_orders[0].unit_minor),e.nominal_damage_minor);
 assert.equal(Number(p.datasets.freight[0].actual_minor)-Number(p.datasets.freight[0].quote_minor),e.unapproved_freight_minor);
});
