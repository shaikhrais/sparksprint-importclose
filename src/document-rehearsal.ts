// Run original-format extraction and explicit sample approval through actual W03-W08 services.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openLocal,loadFixtures,createLocalService} from './store.ts';
import {SCHEMAS,canonicalKey,type Dataset,type Row} from './contract.ts';
import {runNext} from './ingestion.ts';
import type {Selection} from './mapping.ts';
import {makeFixtureDocument,prepareExtraction,confirmExtraction,liveExtractionAdmission} from './document-import.ts';
const sha=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
const oracle=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
const reply=(r:{status:number,body:unknown},statuses:number[])=>{if(!statuses.includes(r.status))throw Error('IMPORT_PIPELINE_'+r.status+':'+JSON.stringify((r.body as any).error??''));return r.body as any};
export function runDocumentRehearsal(names:('exception'|'clean')[]=['exception','clean']){
 const db=openLocal();loadFixtures(db,false);const service=createLocalService(db),results=[];
 // Rehearsal-only evidence ledger in memory. No real persistence/migration or external storage.
 db.exec(`CREATE TEMP TABLE extraction_receipts(tenant TEXT NOT NULL,upload_id TEXT NOT NULL,format TEXT NOT NULL,original_bytes BLOB NOT NULL,original_sha TEXT NOT NULL,derived_sha TEXT NOT NULL,review_digest TEXT NOT NULL,locations_json TEXT NOT NULL,reviewed_by TEXT NOT NULL,PRIMARY KEY(tenant,upload_id)) STRICT`);
 try{
  for(const name of names){
   const tenant=name==='exception'?'TENANT-DEMO-A':'TENANT-DEMO-B',reviewer=name==='exception'?'ALICE':'BOB';
   const token=service.issueFixtureSession(reviewer),other=service.issueFixtureSession(name==='exception'?'BOB':'ALICE');
   try{
    const all=(Object.keys(SCHEMAS) as Dataset[]).map(d=>prepareExtraction(makeFixtureDocument(name,d)));
    const approved=all.map(e=>confirmExtraction(e,e.review_digest,tenant,reviewer));
    if(!approved.every(x=>x.approved_fixture_only)||all.some(e=>e.receipt.tenant!==tenant)||db.prepare('SELECT count(*) AS n FROM source_uploads WHERE tenant_id=?').get(tenant)?.n!==0)throw Error('APPROVAL_OR_SCOPE_REQUIRED');
    const items:Selection[]=[],files=[];
    for(const e of all){
     const r=e.receipt,upload=reply(service.upload(token,tenant,{dataset:r.dataset,filename:r.dataset+'-extracted.csv',mime:'text/csv',fixture_only:true,bytes:e.derived}),[202]);if(runNext(db)!=='succeeded')throw Error('STAGING_FAILED');
     const staged=reply(service.getUpload(token,tenant,upload.upload_id),[200]);if(staged.sha256!==r.derived_sha||staged.row_count!==r.row_count||staged.job_state!=='succeeded')throw Error('STAGING_LINEAGE_MISMATCH');
     const m=reply(service.approveMapping(token,tenant,r.mapping),[201]),p=reply(service.previewUpload(token,tenant,upload.upload_id,r.mapping.mapping_id,m.version),[200]);
     if(p.valid_rows!==r.row_count||p.error_count!==0)throw Error('MAPPING_REVIEW_FAILED');
     db.prepare('INSERT INTO extraction_receipts VALUES(?,?,?,?,?,?,?,?,?)').run(tenant,upload.upload_id,r.format,e.source.bytes,r.original_sha,r.derived_sha,e.review_digest,JSON.stringify(r.locations),reviewer);
     db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(tenant,reviewer,'fixture_extraction_reviewed',e.review_digest);
     items.push({upload_id:upload.upload_id,mapping_id:r.mapping.mapping_id,version:m.version,preview_hash:p.preview_hash});files.push({dataset:r.dataset,format:r.format,original_sha:r.original_sha,derived_sha:r.derived_sha,row_count:r.row_count,source_locations:r.locations});
    }
    const promoted=reply(service.promoteBatch(token,tenant,items),[201]);
    const canonical=db.prepare(`SELECT r.dataset,r.row_key,r.body,r.source_row,r.revision,s.sha256,er.original_bytes,er.original_sha,er.derived_sha,er.locations_json,er.review_digest FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id JOIN promotion_uploads p ON p.tenant_id=r.tenant_id AND p.source_id=r.source_id JOIN extraction_receipts er ON er.tenant=p.tenant_id AND er.upload_id=p.upload_id WHERE r.tenant_id=?`).all(tenant);
    const packet=JSON.parse(readFileSync(new URL('../fixtures/'+name+'/packet.json',import.meta.url),'utf8'));
    const expected=(Object.keys(SCHEMAS) as Dataset[]).flatMap(d=>packet.datasets[d].map((row:Row)=>[d,canonicalKey(d,row),JSON.stringify(row)]));
    const actual=canonical.map(r=>[String(r.dataset),String(r.row_key),String(r.body)]);
    const key=(arr:unknown[])=>JSON.stringify(arr);
    if(JSON.stringify(actual.map(key).sort())!==JSON.stringify(expected.map(key).sort())||canonical.length!==all.reduce((n,e)=>n+e.receipt.row_count,0)||canonical.some(r=>r.revision!==1||r.sha256!==r.derived_sha||sha(r.original_bytes as Uint8Array)!==r.original_sha||!JSON.parse(String(r.locations_json))[Number(r.source_row)-2]||!all.some(e=>e.review_digest===r.review_digest&&e.receipt.original_sha===r.original_sha&&e.receipt.derived_sha===r.derived_sha)))throw Error('ORIGINAL_TO_CANONICAL_LINEAGE_FAILED');
    const run=()=>[service.runProcurement,service.runOperations,service.runCustomsFinance,service.runCostAudit].map(fn=>reply(fn(token,tenant,'2026-12-23'),[201,200]));
    const reports=run(),codes=reports.flatMap(r=>r.findings.map(f=>f.rule_code)).sort(),roll=reports[3].outputs;
    if(JSON.stringify(codes)!==JSON.stringify([...oracle[name].expected_issue_ids].sort())||roll.landed_costs[0].total_minor!==String(oracle[name].provisional_cost_minor)||roll.layer_summary.length!==10)throw Error('RECONCILIATION_ORACLE_MISMATCH');
    const duplicateUploads=all.filter(e=>reply(service.upload(token,tenant,{dataset:e.receipt.dataset,filename:e.receipt.dataset+'-extracted.csv',mime:'text/csv',fixture_only:true,bytes:e.derived}),[200]).duplicate===true).length;
    const duplicatePromotion=reply(service.promoteBatch(token,tenant,items),[200]).duplicate===true,duplicateRuns=run().every((r,i)=>r.duplicate===true&&r.run_id===reports[i].run_id);
    if(duplicateUploads!==16||!duplicatePromotion||!duplicateRuns||service.getReconciliationRun(other,tenant,reports[0].run_id).status!==403)throw Error('REPLAY_OR_TENANT_ISOLATION_FAILED');
    results.push({fixture:name,tenant,formats:Object.fromEntries(['csv','xlsx','pdf'].map(f=>[f,files.filter(x=>x.format===f).length])),file_count:files.length,canonical_rows:canonical.length,original_lineage_verified:true,explicit_review:true,duplicate_uploads:duplicateUploads,duplicate_promotion:duplicatePromotion,duplicate_runs:duplicateRuns,tenant_isolation:true,layers:10,groups:4,candidates:codes.length,landed_cost_minor:roll.landed_costs[0].total_minor,reviewed_sources:files.filter(f=>f.format!=='csv'),promotion_inserted:promoted.inserted});
   }finally{service.revoke(token);service.revoke(other)}
  }
  return {mode:'SYNTHETIC_DOCUMENT_IMPORT_ONLY',results,live_admission:liveExtractionAdmission()};
 }finally{db.close()}
}
