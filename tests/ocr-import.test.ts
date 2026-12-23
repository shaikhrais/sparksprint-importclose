import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseCsv} from '../src/csv.ts';
import {makeFixtureDocument} from '../src/document-import.ts';
import {makeFixtureScan,prepareScan,approveScan,fixtureReviewerDecisions,classifyOCR,liveOCRAdmission,OCR_THRESHOLD} from '../src/ocr-import.ts';
import {runOCRRehearsal} from '../src/ocr-rehearsal.ts';
const A='TENANT-DEMO-A' as const,B='TENANT-DEMO-B' as const;
const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const invoice=()=>prepareScan(makeFixtureScan('exception','invoices'));
test('W16 genuine image-only PDF with actual Tesseract words, scores and image coordinates',()=>{
 const p=invoice();assert.equal(p.source.bytes.subarray(0,5).toString(),'%PDF-');assert.match(p.receipt.engine,/tesseract /);assert.equal(p.receipt.page,1);assert.equal(p.receipt.width,1600);assert.match(p.receipt.image_sha,/^[a-f0-9]{64}$/);assert.equal(p.receipt.fields.length,10);
 for(const f of p.receipt.fields){assert.ok(f.words.length);assert.ok(f.label_words.length);assert.equal(f.confidence,Math.min(...f.words.map(w=>w.confidence)));assert.ok(f.words.every(w=>w.bbox.length===4));assert.notEqual(f.state,'approved')}
});
test('W16 actual PNG receipt and scanned customs document extract distinct mapped fields',()=>{
 const png=prepareScan(makeFixtureScan('clean','receipts')),pdf=prepareScan(makeFixtureScan('clean','customs'));
 assert.equal(png.source.bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.receipt.fields.length,8);assert.equal(pdf.receipt.fields.length,11);assert.ok(png.receipt.fields.some(f=>f.field==='accepted_qty'));assert.ok(pdf.receipt.fields.some(f=>f.field==='duty_minor'));
});
test('W16 threshold is routing rule only; high confidence is not automatic approval',()=>{
 assert.equal(classifyOCR('',null),'missing_evidence');assert.equal(classifyOCR('12',OCR_THRESHOLD-0.1),'low_confidence');assert.equal(classifyOCR('12',OCR_THRESHOLD),'awaiting_review');assert.equal(classifyOCR('12',100),'awaiting_review');
});
test('W16 all fields require explicit verification even for high scores; duplicate decisions rejected',()=>{
 const p=invoice(),d=fixtureReviewerDecisions('exception',p);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',d.slice(1)),/OCR_ALL_FIELDS_REVIEW_REQUIRED/);
 const high=p.receipt.fields.findIndex(f=>f.state==='awaiting_review');assert.ok(high>=0);
 const noConfirmation=d.map((x,i)=>i===high?{...x,verified_against_image:false as never}:x);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',noConfirmation),/OCR_ALL_FIELDS_REVIEW_REQUIRED/);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',d.map((x,i)=>i===0?d[1]:x)),/OCR_ALL_FIELDS_REVIEW_REQUIRED/);
});
test('W16 actual low confidence and changed OCR values require correction reason',()=>{
 const p=invoice(),d=fixtureReviewerDecisions('exception',p),low=p.receipt.fields.findIndex(f=>f.state==='low_confidence');
 assert.ok(low>=0);assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',d.map((x,i)=>i===low?{...x,reason:''}:x)),/OCR_CORRECTION_REASON_REQUIRED/);
 const accepted=approveScan(p,p.review_digest,A,'ALICE',d);assert.ok(accepted.correction_count>0);assert.equal(parseCsv(accepted.derived).rows[0][9],'20000.00');assert.equal(accepted.approval.decisions.length,10);
});
test('W16 absent source text blocks promotion; fixture oracle cannot fill missing field',()=>{
 const p=prepareScan(makeFixtureScan('exception','receipts','received_qty'));assert.equal(p.receipt.fields.find(f=>f.field==='received_qty')?.state,'missing_evidence');assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',fixtureReviewerDecisions('exception',p)),/OCR_MISSING_SOURCE_RESCAN_REQUIRED/);
});
test('W16 reviewed invalid money, quantity and incoherent invoice arithmetic fail before staging',()=>{
 const p=invoice(),d=fixtureReviewerDecisions('exception',p),replace=(field:string,value:string)=>d.map(x=>x.field===field?{...x,value,reason:'Explicit fixture reviewer test'}:x);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',replace('unit_minor','20')),/OCR_INVALID_DECIMAL/);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',replace('invoiced_qty','1e3')),/OCR_INVALID_QUANTITY/);
 assert.throws(()=>approveScan(p,p.review_digest,A,'ALICE',replace('line_minor','20000.01')),/OCR_REVIEWED_ROW_INVALID/);
});
test('W16 cross-tenant review, wrong reviewer, changed scan and stale digest rejected',()=>{
 const p=invoice(),d=fixtureReviewerDecisions('exception',p);
 assert.throws(()=>approveScan(p,p.review_digest,B,'BOB',d),/OCR_REVIEW_SCOPE_OR_DIGEST/);assert.throws(()=>approveScan(p,p.review_digest,A,'BOB',d),/OCR_REVIEW_SCOPE_OR_DIGEST/);assert.throws(()=>approveScan(p,'0'.repeat(64),A,'ALICE',d),/OCR_REVIEW_SCOPE_OR_DIGEST/);
 assert.throws(()=>approveScan({...p,source:{...p.source,bytes:Buffer.concat([p.source.bytes,Buffer.from('changed')])}},p.review_digest,A,'ALICE',d),/OCR_REVIEW_SCOPE_OR_DIGEST/);
});
test('W16 forged receipt with recomputed hash rejected by rerunning actual OCR',()=>{
 const p=invoice(),receipt={...p.receipt,fields:p.receipt.fields.map((f,i)=>i===0?{...f,text:'FAKE-ID'}:f)},review_digest=sha(JSON.stringify(receipt));
 assert.throws(()=>approveScan({...p,receipt,review_digest},review_digest,A,'ALICE',fixtureReviewerDecisions('exception',p)),/OCR_RECHECK_MISMATCH/);
});
test('W16 unsupported input and production OCR fail closed',()=>{
 const p=makeFixtureScan('exception','invoices');assert.equal(liveOCRAdmission().allowed,false);assert.throws(()=>prepareScan({...p,fixture_only:false as never}),/OCR_SOURCE_SCOPE_DENIED/);assert.throws(()=>prepareScan({...p,tenant:'real' as never}),/OCR_SOURCE_SCOPE_DENIED/);assert.throws(()=>prepareScan({...p,bytes:Buffer.alloc(262145)}),/OCR_SOURCE_SCOPE_DENIED/);assert.throws(()=>prepareScan({...p,bytes:Buffer.from('not a pdf')}),/PDF_SIGNATURE/);
 const digital=makeFixtureDocument('exception','invoices');assert.throws(()=>prepareScan({...p,bytes:digital.bytes}),/PDF_SCAN_TEMPLATE|OCR_PARSER_REJECTED/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>makeFixtureScan('exception','invoices'),/PRODUCTION_OCR_DISABLED/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});
test('W16 full six-scan two-tenant review, actual W03–W08 import, exact oracle and idempotency',()=>{
 const r=runOCRRehearsal();assert.deepEqual(r.results.map(x=>x.field_count),[29,29]);assert.deepEqual(r.results.map(x=>x.scan_formats),[{png:1,image_only_pdf:2},{png:1,image_only_pdf:2}]);assert.deepEqual(r.results.map(x=>x.canonical_rows),[35,32]);assert.deepEqual(r.results.map(x=>x.candidates),[9,0]);assert.deepEqual(r.results.map(x=>x.landed_cost_minor),['2311000','1656000']);assert.ok(r.results.every(x=>x.source_image_lineage_verified&&x.all_fields_explicitly_reviewed&&x.tenant_isolation&&x.duplicate_uploads===16&&x.duplicate_runs&&x.duplicate_promotion&&x.layers===10&&x.groups===4));assert.equal(r.live_admission.allowed,false);
});
