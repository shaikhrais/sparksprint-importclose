// W16 actual Tesseract + explicit synthetic review, then actual W03-W08 processing.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openLocal,loadFixtures,createLocalService} from './store.ts';
import {SCHEMAS,canonicalKey,type Dataset,type Row} from './contract.ts';
import {runNext} from './ingestion.ts';
import type {Selection,MappingSpec} from './mapping.ts';
import {makeFixtureDocument,prepareExtraction,confirmExtraction} from './document-import.ts';
import {OCR_DATASETS,makeFixtureScan,prepareScan,approveScan,fixtureReviewerDecisions,liveOCRAdmission} from './ocr-import.ts';
const hash=(x:Uint8Array|string)=>createHash('sha256').update(x).digest('hex');
const oracle=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
const ok=(r:{status:number,body:unknown},statuses:number[])=>{if(!statuses.includes(r.status))throw Error('OCR_PIPELINE_'+r.status+':'+JSON.stringify((r.body as any).error??''));return r.body as any};
export function runOCRRehearsal(names:('exception'|'clean')[]=['exception','clean']){
 const db=openLocal();loadFixtures(db,false);const service=createLocalService(db),results=[];
 // Local temporary evidence only; no durable production schema or actual approval signatures.
 db.exec('CREATE TEMP TABLE scan_reviews(tenant TEXT NOT NULL,upload_id TEXT NOT NULL,original_bytes BLOB NOT NULL,original_sha TEXT NOT NULL,derived_sha TEXT NOT NULL,receipt_json TEXT NOT NULL,approval_json TEXT NOT NULL,approval_digest TEXT NOT NULL,PRIMARY KEY(tenant,upload_id)) STRICT');
 try{
  for(const name of names){
   const tenant=name==='exception'?'TENANT-DEMO-A':'TENANT-DEMO-B',reviewer=name==='exception'?'ALICE':'BOB',token=service.issueFixtureSession(reviewer),other=service.issueFixtureSession(name==='exception'?'BOB':'ALICE');
   try{
    // Complete review for the entire packet before creating any staged upload.
    const scans=OCR_DATASETS.map(d=>{const p=prepareScan(makeFixtureScan(name,d));const a=approveScan(p,p.review_digest,tenant,reviewer,fixtureReviewerDecisions(name,p));return {p,a}});
    const rest=(Object.keys(SCHEMAS) as Dataset[]).filter(d=>!(OCR_DATASETS as readonly Dataset[]).includes(d)).map(d=>{const e=prepareExtraction(makeFixtureDocument(name,d));confirmExtraction(e,e.review_digest,tenant,reviewer);return e});
    const entries:{dataset:Dataset,derived:Buffer,sha:string,mapping:MappingSpec,rows:number,scan?:typeof scans[number]}[]=[
     ...scans.map(s=>({dataset:s.p.source.dataset,derived:s.a.derived,sha:s.a.approval.derived_sha,mapping:s.a.approval.mapping,rows:1,scan:s})),
     ...rest.map(e=>({dataset:e.receipt.dataset,derived:e.derived,sha:e.receipt.derived_sha,mapping:e.receipt.mapping,rows:e.receipt.row_count}))
    ];
    if(entries.length!==16||db.prepare('SELECT count(*) n FROM source_uploads WHERE tenant_id=?').get(tenant)?.n!==0)throw Error('OCR_BATCH_SCOPE');
    const items:Selection[]=[];
    for(const e of entries){
     const u=ok(service.upload(token,tenant,{dataset:e.dataset,filename:e.dataset+'-ocr-rehearsal.csv',mime:'text/csv',fixture_only:true,bytes:e.derived}),[202]);
     if(runNext(db)!=='succeeded')throw Error('OCR_STAGING_FAILED');
     const s=ok(service.getUpload(token,tenant,u.upload_id),[200]);if(s.sha256!==e.sha||s.row_count!==e.rows||s.job_state!=='succeeded')throw Error('OCR_STAGE_LINEAGE');
     const m=ok(service.approveMapping(token,tenant,e.mapping),[201]),p=ok(service.previewUpload(token,tenant,u.upload_id,e.mapping.mapping_id,m.version),[200]);
     if(p.valid_rows!==e.rows||p.error_count!==0)throw Error('OCR_MAPPING_FAILED');
     if(e.scan){
      const {p:scan,a}=e.scan;db.prepare('INSERT INTO scan_reviews VALUES(?,?,?,?,?,?,?,?)').run(tenant,u.upload_id,scan.source.bytes,scan.receipt.original_sha,e.sha,JSON.stringify(scan.receipt),JSON.stringify(a.approval),a.approval_digest);
      db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,reviewer,'fixture_ocr_reviewed',a.approval_digest);
     }
     items.push({upload_id:u.upload_id,mapping_id:e.mapping.mapping_id,version:m.version,preview_hash:p.preview_hash});
    }
    ok(service.promoteBatch(token,tenant,items),[201]);
    const all=db.prepare('SELECT dataset,row_key,body FROM canonical_rows WHERE tenant_id=?').all(tenant);
    const packet=JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8')),expected=(Object.keys(SCHEMAS) as Dataset[]).flatMap(d=>packet.datasets[d].map((r:Row)=>JSON.stringify([d,canonicalKey(d,r),JSON.stringify(r)]))).sort();
    if(JSON.stringify(all.map(r=>JSON.stringify([r.dataset,r.row_key,r.body])).sort())!==JSON.stringify(expected))throw Error('OCR_ORACLE_ROWS_MISMATCH');
    const traces=db.prepare(`SELECT r.dataset,r.source_row,r.revision,s.sha256,er.original_bytes,er.original_sha,er.derived_sha,er.receipt_json,er.approval_json,er.approval_digest FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id JOIN promotion_uploads p ON p.tenant_id=r.tenant_id AND p.source_id=r.source_id JOIN scan_reviews er ON er.tenant=p.tenant_id AND er.upload_id=p.upload_id WHERE r.tenant_id=?`).all(tenant);
    if(traces.length!==3||!traces.every(t=>{
     const receipt=JSON.parse(String(t.receipt_json)),approval=JSON.parse(String(t.approval_json));
     return t.revision===1&&t.source_row===2&&t.sha256===t.derived_sha&&hash(t.original_bytes as Uint8Array)===t.original_sha&&receipt.tenant===tenant&&receipt.dataset===t.dataset&&receipt.original_sha===t.original_sha&&receipt.image_sha===approval.image_sha&&receipt.fields.every(f=>f.words.length&&f.words.every(w=>w.bbox.length===4))&&approval.review_digest===hash(String(t.receipt_json))&&approval.derived_sha===t.derived_sha&&approval.reviewer===reviewer&&hash(String(t.approval_json))===t.approval_digest;
    }))throw Error('OCR_ORIGINAL_IMAGE_LINEAGE_FAILED');
    const run=()=>[service.runProcurement,service.runOperations,service.runCustomsFinance,service.runCostAudit].map(fn=>ok(fn(token,tenant,'2026-12-23'),[201,200]));
    const reports=run(),codes=reports.flatMap(r=>r.findings.map(f=>f.rule_code)).sort(),roll=reports[3].outputs;
    if(JSON.stringify(codes)!==JSON.stringify([...oracle[name].expected_issue_ids].sort())||roll.landed_costs[0].total_minor!==String(oracle[name].provisional_cost_minor)||roll.layer_summary.length!==10)throw Error('OCR_RECONCILIATION_ORACLE');
    const duplicateUploads=entries.filter(e=>ok(service.upload(token,tenant,{dataset:e.dataset,filename:e.dataset+'-ocr-rehearsal.csv',mime:'text/csv',fixture_only:true,bytes:e.derived}),[200]).duplicate===true).length,
     duplicatePromotion=ok(service.promoteBatch(token,tenant,items),[200]).duplicate===true,duplicateRuns=run().every((r,i)=>r.duplicate===true&&r.run_id===reports[i].run_id);
    if(duplicateUploads!==16||!duplicatePromotion||!duplicateRuns||service.getReconciliationRun(other,tenant,reports[0].run_id).status!==403)throw Error('OCR_REPLAY_OR_SCOPE_FAILED');
    const fields=scans.flatMap(s=>s.p.receipt.fields);
    results.push({fixture:name,tenant,scan_count:3,scan_formats:{png:1,image_only_pdf:2},field_count:fields.length,low_confidence:fields.filter(f=>f.state==='low_confidence').length,corrections:scans.reduce((n,s)=>n+s.a.correction_count,0),all_fields_explicitly_reviewed:true,review_mode:'SYNTHETIC_ORACLE_NOT_HUMAN',source_image_lineage_verified:true,tenant_isolation:true,canonical_rows:all.length,duplicate_uploads:duplicateUploads,duplicate_promotion:duplicatePromotion,duplicate_runs:duplicateRuns,groups:4,layers:10,candidates:codes.length,landed_cost_minor:roll.landed_costs[0].total_minor,engine:scans[0].p.receipt.engine});
   }finally{service.revoke(token);service.revoke(other)}
  }
  return {mode:'LOCAL_SYNTHETIC_OCR_REHEARSAL',results,live_admission:liveOCRAdmission()};
 }finally{db.close()}
}
