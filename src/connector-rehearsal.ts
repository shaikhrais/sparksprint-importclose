// Exercise actual W03–W08 services from paginated connector data, not a seeded canonical database.
import {readFileSync} from 'node:fs';
import {createLocalService,openLocal,loadFixtures} from './store.ts';
import {runNext} from './ingestion.ts';
import {SCHEMAS} from './contract.ts';
import {collectFixtureBatch,DATE,liveAdmission,type Fixture} from './connectors.ts';
import type {Selection,MappingSpec} from './mapping.ts';
const expected=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
type Dict=Record<string,any>;
const ok=(r:{status:number,body:unknown},statuses:number[])=>{if(!statuses.includes(r.status))throw Error('PIPELINE_FAILED_'+r.status);return r.body as Dict};
export function runConnectorRehearsal(names:Fixture[]=['exception','clean'],options:Parameters<typeof collectFixtureBatch>[1]={}){
 const db=openLocal();loadFixtures(db,false);const service=createLocalService(db),results=[];
 try{
  for(const name of names){
   // Collection failure happens before issuing a session or submitting any source.
   const batch=collectFixtureBatch(name,options),tenant=batch.tenant,token=service.issueFixtureSession(name==='exception'?'ALICE':'BOB');
   const other=service.issueFixtureSession(name==='exception'?'BOB':'ALICE');
   const counts=()=>Object.fromEntries(['source_uploads','canonical_rows','reconciliation_runs','promotion_uploads'].map(t=>[t,Number(db.prepare('SELECT count(*) AS n FROM '+t+' WHERE tenant_id=?').get(tenant)?.n)]));
   try{
    if(counts().source_uploads!==0)throw Error('FRESH_REHEARSAL_REQUIRED');
    batch.assertAuthorized();
    const items:Selection[]=[];
    for(const f of batch.files){
     const u=ok(service.upload(token,tenant,{dataset:f.dataset,filename:f.filename,mime:'text/csv',fixture_only:true,bytes:f.bytes}),[202]);
     if(runNext(db)!=='succeeded')throw Error('STAGING_FAILED');
     const stage=ok(service.getUpload(token,tenant,u.upload_id),[200]);
     if(stage.sha256!==f.sha256||stage.row_count!==f.rows||stage.job_state!=='succeeded')throw Error('STAGING_EVIDENCE_INVALID');
     const headers=Object.keys(SCHEMAS[f.dataset]),mapping_id='CONNECTOR-'+f.dataset;
     const spec:MappingSpec={mapping_id,expected_version:0,dataset:f.dataset,headers,fields:Object.fromEntries(headers.map(k=>[k,{header:k,transform:'strict'}])),ignored_headers:[]};
     const map=ok(service.approveMapping(token,tenant,spec),[201]);
     const preview=ok(service.previewUpload(token,tenant,u.upload_id,mapping_id,map.version),[200]);
     items.push({upload_id:u.upload_id,mapping_id,version:map.version,preview_hash:preview.preview_hash});
    }
    batch.assertAuthorized();
    ok(service.promoteBatch(token,tenant,items),[201]);
    const canonical=db.prepare('SELECT r.dataset,r.source_row,r.revision,s.sha256 FROM canonical_rows r JOIN source_files s ON r.tenant_id=s.tenant_id AND r.source_id=s.id WHERE r.tenant_id=?').all(tenant);
    if(canonical.length!==batch.files.reduce((n,f)=>n+f.rows,0)||!canonical.every(r=>r.revision===1&&Number(r.source_row)>0&&batch.files.some(f=>f.dataset===r.dataset&&f.sha256===r.sha256)))throw Error('LINEAGE_MISMATCH');
    const run=()=>[service.runProcurement,service.runOperations,service.runCustomsFinance,service.runCostAudit].map(fn=>ok(fn(token,tenant,DATE),[200,201]));
    const reports=run(),codes=reports.flatMap(r=>r.findings.map((f:Dict)=>f.rule_code)).sort(),roll=reports[3].outputs;
    if(JSON.stringify(codes)!==JSON.stringify([...expected[name].expected_issue_ids].sort())||roll.landed_costs.length!==1||roll.landed_costs[0].total_minor!==String(expected[name].provisional_cost_minor)||roll.layer_summary.length!==10)throw Error('ORACLE_MISMATCH');
    const before=counts(),refresh=collectFixtureBatch(name,options);
    refresh.assertAuthorized();
    if(refresh.snapshot_sha!==batch.snapshot_sha)throw Error('REFRESH_DRIFT');
    const duplicateUploads=refresh.files.filter(f=>ok(service.upload(token,tenant,{dataset:f.dataset,filename:f.filename,mime:'text/csv',fixture_only:true,bytes:f.bytes}),[200]).duplicate===true).length;
    const duplicatePromotion=ok(service.promoteBatch(token,tenant,items),[200]).duplicate===true;
    const duplicateRuns=run().every((r,i)=>r.duplicate===true&&r.run_id===reports[i].run_id);
    if(duplicateUploads!==16||!duplicatePromotion||!duplicateRuns||JSON.stringify(counts())!==JSON.stringify(before)||service.readRows(other,tenant,'suppliers').status!==403||service.getReconciliationRun(other,tenant,reports[0].run_id).status!==403)throw Error('REPLAY_OR_ISOLATION_FAILURE');
    results.push({fixture:name,tenant,provider_families:5,source_files:batch.files.length,canonical_rows:canonical.length,pages:batch.pages,reads:batch.reads,retries:batch.retries,source_hashes_verified:true,source_lineage_verified:true,duplicate_uploads:duplicateUploads,duplicate_promotion:duplicatePromotion,duplicate_runs:duplicateRuns,tenant_isolation_verified:true,groups:reports.length,layers:roll.layer_summary.length,candidates:codes.length,rule_codes:codes,landed_cost_minor:roll.landed_costs[0].total_minor,cost_state:roll.landed_costs[0].state,snapshot_sha:batch.snapshot_sha});
   }finally{service.revoke(token);service.revoke(other)}
  }
  return {fixture_only:true,results,live_admission:liveAdmission()};
 }finally{db.close()}
}
