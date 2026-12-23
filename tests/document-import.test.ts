import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseCsv} from '../src/csv.ts';
import {makeFixtureDocument,prepareExtraction,confirmExtraction,liveExtractionAdmission} from '../src/document-import.ts';
import {runDocumentRehearsal} from '../src/document-rehearsal.ts';
const A='TENANT-DEMO-A' as const,B='TENANT-DEMO-B' as const;
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
function changeWorkbook(bytes:Buffer,code:string){
 const r=spawnSync('python3',['-I','-c',`import io,sys,base64
from openpyxl import load_workbook
w=load_workbook(io.BytesIO(base64.b64decode(sys.stdin.read())))
s=w.active
${code}
out=io.BytesIO()
w.save(out)
print(base64.b64encode(out.getvalue()).decode())
`],{input:bytes.toString('base64'),encoding:'utf8',timeout:12000,maxBuffer:1048576});
 assert.equal(r.status,0,r.stderr);return Buffer.from(r.stdout.trim(),'base64');
}
test('W15 actual fixture CSV uses exact original bytes and logical record provenance',()=>{
 const e=prepareExtraction(makeFixtureDocument('exception','suppliers'));assert.deepEqual(e.source.bytes,e.derived);assert.equal(e.receipt.original_sha,e.receipt.derived_sha);assert.deepEqual(e.receipt.locations,[{logical_record:2}]);assert.equal(confirmExtraction(e,e.review_digest,A,'ALICE').approved_fixture_only,true);
});
test('W15 actual XLSX extraction retains worksheet row, ID and decimal money for approved conversion',()=>{
 const s=makeFixtureDocument('exception','purchase_orders'),e=prepareExtraction(s),p=parseCsv(e.derived);
 assert.equal(s.bytes.readUInt32LE(0),0x04034b50);assert.equal(p.rows[0][0],'PO-SAMPLE-001');assert.equal(p.rows[0][7],'20.00');assert.deepEqual(e.receipt.locations,[{sheet:'Records',row:2}]);assert.equal(e.receipt.mapping.fields.unit_minor.transform,'major_to_minor_2');assert.notEqual(e.receipt.original_sha,e.receipt.derived_sha);
});
test('W15 actual text PDF invoice extracted with page/text-line and exact amount scale',()=>{
 const e=prepareExtraction(makeFixtureDocument('exception','invoices')),p=parseCsv(e.derived);assert.equal(e.source.bytes.subarray(0,5).toString(),'%PDF-');assert.equal(p.rows[0][0],'INV-SAMPLE-001');assert.equal(p.rows[0][9],'20000.00');assert.deepEqual(e.receipt.locations,[{page:1,text_line:3}]);assert.equal(e.receipt.mapping.fields.line_minor.transform,'major_to_minor_2');
});
test('W15 source scope and file type mismatch blocked, live admission denied',()=>{
 const s=makeFixtureDocument('clean','suppliers');assert.equal(liveExtractionAdmission().allowed,false);assert.throws(()=>prepareExtraction({...s,fixture_only:false as never}),/SOURCE_SCOPE_OR_FORMAT_DENIED/);assert.throws(()=>prepareExtraction({...s,tenant:'REAL' as never}),/SOURCE_SCOPE_OR_FORMAT_DENIED/);assert.throws(()=>prepareExtraction({...s,format:'pdf'}),/SOURCE_SCOPE_OR_FORMAT_DENIED/);assert.throws(()=>prepareExtraction({...s,bytes:Buffer.alloc(262145)}),/SOURCE_SCOPE_OR_FORMAT_DENIED/);
 const old=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>makeFixtureDocument('clean','suppliers'),/PRODUCTION_EXTRACTION_DISABLED/)}finally{if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old}
});
test('W15 wrong reviewer, tenant, stale digest and modified source or derivative denied',()=>{
 const e=prepareExtraction(makeFixtureDocument('exception','suppliers'));assert.throws(()=>confirmExtraction(e,e.review_digest,B,'BOB'),/EXTRACTION_REVIEW_MISMATCH/);assert.throws(()=>confirmExtraction(e,e.review_digest,A,'BOB'),/EXTRACTION_REVIEW_MISMATCH/);assert.throws(()=>confirmExtraction(e,'0'.repeat(64),A,'ALICE'),/EXTRACTION_REVIEW_MISMATCH/);
 assert.throws(()=>confirmExtraction({...e,derived:Buffer.concat([e.derived,Buffer.from('x')])},e.review_digest,A,'ALICE'),/EXTRACTION_REVIEW_MISMATCH/);
 assert.throws(()=>confirmExtraction({...e,source:{...e.source,bytes:Buffer.concat([e.source.bytes,Buffer.from('x')])}},e.review_digest,A,'ALICE'),/EXTRACTION_REVIEW_MISMATCH/);
});
test('W15 forged derived CSV plus recomputed receipt digest still fails against original bytes',()=>{
 const e=prepareExtraction(makeFixtureDocument('exception','suppliers'));const derived=Buffer.from(e.derived.toString().replace('Fictitious','Changed')),receipt={...e.receipt,derived_sha:digest(derived)},review_digest=digest(JSON.stringify(receipt));
 assert.throws(()=>confirmExtraction({...e,derived,receipt,review_digest},review_digest,A,'ALICE'),/EXTRACTION_RECHECK_MISMATCH/);
});
test('W15 CSV invalid headers, formula-like text, and binary rejected before mapping',()=>{
 const s=makeFixtureDocument('exception','suppliers');assert.throws(()=>prepareExtraction({...s,bytes:Buffer.from(s.bytes.toString().replace('Fictitious Supplier 001','=1+1'))}),/FORMULA_REVIEW_REQUIRED/);assert.throws(()=>prepareExtraction({...s,bytes:Buffer.from(s.bytes.toString().replace('supplier_id','unknown'))}),/TEMPLATE_MAPPING_REVIEW_REQUIRED/);assert.throws(()=>prepareExtraction({...s,bytes:Buffer.from([0x00,0xff])}),/INVALID_UTF8|BINARY_OR_CONTROL/);
});
test('W15 actual XLSX formula and hidden rows rejected; do not evaluate cached value',()=>{
 const s=makeFixtureDocument('exception','purchase_orders');
 assert.throws(()=>prepareExtraction({...s,bytes:changeWorkbook(s.bytes,"s['H2']='=1+1'")}),/XLSX_UNSUPPORTED_FEATURE|XLSX_ACTIVE_OR_ERROR_CELL/);
 assert.throws(()=>prepareExtraction({...s,bytes:changeWorkbook(s.bytes,"s.row_dimensions[2].hidden=True")}),/XLSX_HIDDEN_DATA/);
});
test('W15 actual XLSX ambiguous numeric representation and additional sheet rejected',()=>{
 const s=makeFixtureDocument('exception','purchase_orders');
 assert.throws(()=>prepareExtraction({...s,bytes:changeWorkbook(s.bytes,"s['H2']=20.25")}),/XLSX_AMBIGUOUS_TYPED_CELL/);
 assert.throws(()=>prepareExtraction({...s,bytes:changeWorkbook(s.bytes,"w.create_sheet('Extra')")}),/XLSX_UNSUPPORTED_PART_OR_SIZE|XLSX_SHEET_TEMPLATE/);
});
test('W15 XLSX and PDF signatures checked before parser, PDF template absence held for review',()=>{
 const x=makeFixtureDocument('exception','receipts');assert.throws(()=>prepareExtraction({...x,bytes:Buffer.from('not a zip')}),/XLSX_SIGNATURE/);
 const p=makeFixtureDocument('exception','invoices');assert.throws(()=>prepareExtraction({...p,bytes:Buffer.from('not PDF')}),/PDF_SIGNATURE/);
 const bytes=Buffer.from(p.bytes);const i=bytes.indexOf('IMPORTCLOSE FIXTURE INVOICE V1');assert.ok(i>=0);Buffer.from('UNSUPPORTED').copy(bytes,i);
 assert.throws(()=>prepareExtraction({...p,bytes}),/PDF_MANUAL_REVIEW_REQUIRED|PARSER_REJECTED/);
});
test('W15 full mixed-format two-tenant workflow, exact independent row oracle and original provenance',()=>{
 const r=runDocumentRehearsal();assert.equal(r.live_admission.allowed,false);assert.deepEqual(r.results.map(x=>x.formats),[{csv:13,xlsx:2,pdf:1},{csv:13,xlsx:2,pdf:1}]);assert.deepEqual(r.results.map(x=>x.canonical_rows),[35,32]);assert.deepEqual(r.results.map(x=>x.candidates),[9,0]);assert.deepEqual(r.results.map(x=>x.landed_cost_minor),['2311000','1656000']);assert.ok(r.results.every(x=>x.layers===10&&x.groups===4&&x.explicit_review&&x.original_lineage_verified&&x.tenant_isolation&&x.duplicate_uploads===16&&x.duplicate_promotion&&x.duplicate_runs));
});
