// Run a fresh, in-memory, loopback-only pilot rehearsal through the existing portal API.
// Does not use live records, customer identities, credentials, network providers or persistent data.
import {readFileSync} from 'node:fs';
import {createPortal} from './portal.ts';
import {createPilotRehearsal,realPilotAdmission,PILOT_DATE,type FixtureName} from './pilot.ts';
import type {Finding} from './rules/procurement.ts';
type Dict=Record<string,any>;
const ORACLE=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
export async function runPilotRehearsal(fixture:FixtureName){
 const lifecycle=createPilotRehearsal(fixture),scope=lifecycle.snapshot().scope,p=createPortal(false);
 try{
  await new Promise<void>((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
  const address=p.server.address();if(!address||typeof address==='string')throw Error('Local rehearsal transport unavailable');
  const base='http://127.0.0.1:'+address.port;
  const request=async(path:string,method='GET',payload:unknown={},cookie='')=>{
   const headers:Record<string,string>={Cookie:cookie};if(method==='POST'){headers['Content-Type']='application/json';headers.Origin=base}
   const res=await fetch(base+path,{method,headers,...(method==='POST'?{body:JSON.stringify(payload)}:{})});
   const data=await res.json() as Dict;return {status:res.status,data,cookie:res.headers.get('set-cookie')?.split(';')[0]??''};
  };
  const ok=async(path:string,method='GET',payload:unknown={},cookie='')=>{const r=await request(path,method,payload,cookie);if(r.status!==200)throw Error('Rehearsal '+path+' failed: '+String(r.data.error??r.status));return r};
  const roles=lifecycle.personas(),admin=(await ok('/api/session','POST',{persona:roles.admin})).cookie,customer=(await ok('/api/session','POST',{persona:roles.customer})).cookie;
  const other=(await ok('/api/session','POST',{persona:fixture==='exception'?'customer-b':'customer-a'})).cookie;
  lifecycle.reviewScope('fixture_admin',scope,PILOT_DATE);
  lifecycle.authorize('mock_importer',scope,PILOT_DATE,'2026-12-24');
  lifecycle.checkBeforeOperation('fixture_admin',scope,'mock_authorized',PILOT_DATE);
  const stage=(await ok('/api/stage','POST',{},admin)).data;
  const manifest=JSON.parse(readFileSync(new URL('../fixtures/'+fixture+'/manifest.json',import.meta.url),'utf8'));
  const verified=stage.sources.length===manifest.files.length&&stage.sources.every((s:Dict)=>s.job_state==='succeeded'&&manifest.files.some((f:Dict)=>s.dataset===f.dataset&&s.sha256===f.sha256));
  lifecycle.stage('fixture_admin',scope,PILOT_DATE,{staged:stage.sources.length,manifest_verified:verified});
  lifecycle.checkBeforeOperation('fixture_admin',scope,'staged',PILOT_DATE);
  const promotion=(await ok('/api/promote','POST',{},admin)).data;
  const promoted=promotion.sources.filter((s:Dict)=>s.batch_id&&s.mapping_version>0);
  const canonical=p.db.prepare('SELECT r.dataset,r.source_row,r.revision,s.sha256 FROM canonical_rows r JOIN source_files s ON r.tenant_id=s.tenant_id AND r.source_id=s.id WHERE r.tenant_id=?').all(scope.tenant);
  const lineage=canonical.length===manifest.files.reduce((n:number,f:Dict)=>n+f.row_count,0)&&canonical.every(r=>r.revision===1&&Number(r.source_row)>0&&manifest.files.some((f:Dict)=>f.dataset===r.dataset&&f.sha256===r.sha256));
  lifecycle.promote('fixture_admin',scope,PILOT_DATE,{promoted:promoted.length,source_lineage_verified:lineage});
  lifecycle.checkBeforeOperation('fixture_admin',scope,'promoted',PILOT_DATE);
  await ok('/api/reconcile','POST',{as_of:PILOT_DATE},admin);
  const dash=(await ok('/api/dashboard','GET',{},admin)).data,roll=dash.reports.find((r:Dict)=>r.rule_group==='cost_audit')?.outputs;
  const findings=dash.reports.flatMap((r:Dict)=>(r.findings as Finding[]).map(f=>({run_id:r.run_id,f}))) as {run_id:string,f:Finding}[];
  const expected=ORACLE[fixture],codes=findings.map(x=>x.f.rule_code).sort();
  const costMatched=roll?.landed_costs.length===1&&roll.landed_costs[0].total_minor===String(expected.provisional_cost_minor);
  // Exact independent rule-code oracle, not a raw finding count alone.
  if(JSON.stringify(codes)!==JSON.stringify([...expected.expected_issue_ids].sort()))throw Error('Unexpected reconciliation rule outcomes');
  lifecycle.reconcile('fixture_admin',scope,PILOT_DATE,{groups:dash.reports.length,layers:roll.layer_summary.length,candidates:findings.length,expected_candidates:expected.expected_issue_ids.length,expected_cost_matched:costMatched});
  let checked=0;for(const {run_id,f} of findings){
   const trace=(await ok('/api/evidence?run_id='+encodeURIComponent(run_id)+'&issue_id='+encodeURIComponent(f.issue_id),'GET',{},admin)).data;
   if(trace.evidence.length!==f.evidence.length||!trace.evidence.every((e:Dict)=>e.source_sha256.length===64&&e.data))throw Error('Missing fixture evidence');
   const state=await ok('/api/review','POST',{run_id,issue_id:f.issue_id,state:'needs_evidence'},admin);
   if(state.data.candidate_status!=='candidate_review')throw Error('Candidate was unexpectedly finalized');
   checked++;
  }
  const customerReport=(await ok('/api/dashboard','GET',{},customer)).data,otherReport=(await ok('/api/dashboard','GET',{},other)).data;
  const isolation=customerReport.reports.length===4&&customerReport.reviews.length===findings.length&&customerReport.sources===undefined&&otherReport.reports.length===0&&otherReport.progress.staged===0&&(await request('/api/stage','POST',{},customer)).status===403;
  lifecycle.review('fixture_reviewer',scope,PILOT_DATE,{reviewed:checked,tenant_isolation_verified:isolation});
  lifecycle.accept('mock_importer',scope,PILOT_DATE);lifecycle.close('fixture_admin',PILOT_DATE);
  return {...lifecycle.snapshot(),rule_codes:codes,estimated_cost_minor:roll.landed_costs[0].total_minor,cost_state:roll.landed_costs[0].state,real_admission:realPilotAdmission()};
 }finally{await p.close()}
}
