import type {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {SCHEMAS,VERSION,canonicalKey,validatePacket,validCell,type Dataset,type Packet,type Row} from './contract.ts';
import {evaluateProcurement,PROCUREMENT_VERSION,PROCUREMENT_DATASETS,type CanonicalInput,type Evidence} from './rules/procurement.ts';
import {evaluateOperations,OPERATIONS_VERSION,OPERATIONS_DATASETS} from './rules/operations.ts';
import {evaluateCustomsFinance,CUSTOMS_FINANCE_VERSION,CUSTOMS_FINANCE_DATASETS} from './rules/customs-finance.ts';
import {evaluateCostAudit,COST_AUDIT_VERSION,COST_AUDIT_DATASETS} from './rules/cost-audit.ts';
const GROUPS={procurement:{version:PROCUREMENT_VERSION,datasets:PROCUREMENT_DATASETS,evaluate:evaluateProcurement},operations:{version:OPERATIONS_VERSION,datasets:OPERATIONS_DATASETS,evaluate:evaluateOperations},customs_finance:{version:CUSTOMS_FINANCE_VERSION,datasets:CUSTOMS_FINANCE_DATASETS,evaluate:evaluateCustomsFinance},cost_audit:{version:COST_AUDIT_VERSION,datasets:COST_AUDIT_DATASETS,evaluate:evaluateCostAudit}} as const;
type Group=keyof typeof GROUPS;
type Reply={status:number,body:Record<string,unknown>};
const response=(status:number,body:Record<string,unknown>):Reply=>({status,body});
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
function allowed(db:DatabaseSync,tenant:string,user:string){
 return !!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1 AND m.role IN ('customer_admin','analyst')").get(tenant,user);
}
const tx=<T>(db:DatabaseSync,fn:()=>T):T=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
function audit(db:DatabaseSync,tenant:string,user:string,operation:string,id:string){db.prepare('INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,?)').run(tenant,user,operation,id,'allowed')}
function snapshot(db:DatabaseSync,tenant:string,datasets:readonly Dataset[]){
 const rows=db.prepare('SELECT r.dataset,r.row_key,r.revision,r.source_id,r.source_row,r.body,s.sha256,s.dataset AS source_dataset FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id WHERE r.tenant_id=? AND r.revision=(SELECT max(x.revision) FROM canonical_rows x WHERE x.tenant_id=r.tenant_id AND x.dataset=r.dataset AND x.row_key=r.row_key) ORDER BY r.dataset,r.row_key LIMIT 10001').all(tenant);
 if(rows.length>10000)return {error:'SNAPSHOT_LIMIT'} as const;
 const input=Object.fromEntries(Object.keys(SCHEMAS).map(d=>[d,[]])) as CanonicalInput;
 try{
 for(const r of rows){
  if(!Object.hasOwn(SCHEMAS,String(r.dataset))||r.dataset!==r.source_dataset)return {error:'CANONICAL_PROVENANCE_INVALID'} as const;
  const d=r.dataset as Dataset,data=JSON.parse(String(r.body)) as Row;
  if(canonicalKey(d,data)!==r.row_key)return {error:'CANONICAL_KEY_INVALID'} as const;
  const evidence:Evidence={dataset:d,row_key:String(r.row_key),revision:Number(r.revision),source_id:String(r.source_id),source_row:Number(r.source_row),source_sha256:String(r.sha256)};
  input[d].push({data,evidence});
 }
 }catch{return {error:'CANONICAL_ROW_INVALID'} as const}
 const packet:Packet={schema_version:VERSION,fixture_only:true,tenant_id:tenant,datasets:Object.fromEntries(Object.entries(input).map(([d,list])=>[d,list.map(r=>r.data)])) as Packet['datasets']};
 if(validatePacket(packet).length)return {error:'CANONICAL_PACKET_INVALID'} as const;
 const refs=datasets.flatMap(d=>input[d].map(r=>({...r.evidence,body_sha256:sha(JSON.stringify(r.data))})));
 return {input,refs,snapshotSha:sha(JSON.stringify(refs))} as const;
}
function report(db:DatabaseSync,tenant:string,id:string){
 const run=db.prepare('SELECT id,rule_group,rule_version,as_of,snapshot_sha,coverage_json,finding_count,created_ms,outputs_json FROM reconciliation_runs WHERE tenant_id=? AND id=?').get(tenant,id);
 if(!run)return;
 return {run_id:run.id,rule_group:run.rule_group,rule_version:run.rule_version,as_of:run.as_of,snapshot_sha:run.snapshot_sha,coverage:JSON.parse(String(run.coverage_json)),finding_count:run.finding_count,findings:db.prepare('SELECT finding_json FROM reconciliation_findings WHERE tenant_id=? AND run_id=? ORDER BY rule_code,issue_id').all(tenant,id).map(r=>JSON.parse(String(r.finding_json))),fixture_only:true,...(run.outputs_json===null?{}:{outputs:JSON.parse(String(run.outputs_json))})};
}
function runGroup(db:DatabaseSync,tenant:string,user:string,asOf:string,group:Group,now:number):Reply{
 const config=GROUPS[group];
 if(!allowed(db,tenant,user))return response(403,{error:'forbidden'});
 if(!validCell('date',asOf))return response(400,{error:'INVALID_AS_OF'});
 return tx(db,()=>{
 const s=snapshot(db,tenant,config.datasets);if('error' in s)return response(422,{error:s.error});
 const prior=db.prepare('SELECT id FROM reconciliation_runs WHERE tenant_id=? AND rule_group=? AND rule_version=? AND as_of=? AND snapshot_sha=?').get(tenant,group,config.version,asOf,s.snapshotSha);
 if(prior){audit(db,tenant,user,'reconciliation_reused',String(prior.id));return response(200,{...report(db,tenant,String(prior.id)),duplicate:true})}
 const result=config.evaluate(s.input,tenant,asOf),{findings,coverage}=result,id=randomUUID();
 db.prepare('INSERT INTO reconciliation_runs(tenant_id,id,rule_group,rule_version,as_of,snapshot_sha,snapshot_json,coverage_json,created_by,created_ms,finding_count,outputs_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(tenant,id,group,config.version,asOf,s.snapshotSha,JSON.stringify(s.refs),JSON.stringify(coverage),user,now,findings.length,'outputs' in result?JSON.stringify(result.outputs):null);
 for(const f of findings)db.prepare('INSERT INTO reconciliation_findings VALUES(?,?,?,?,?,?,?)').run(tenant,id,f.issue_id,f.rule_code,f.layer,f.severity,JSON.stringify(f));
 audit(db,tenant,user,'reconciliation_completed',id);
 return response(201,{...report(db,tenant,id),duplicate:false});
 });
}
export function runProcurement(db:DatabaseSync,tenant:string,user:string,asOf:string,now=Date.now()):Reply{return runGroup(db,tenant,user,asOf,'procurement',now)}
export function runOperations(db:DatabaseSync,tenant:string,user:string,asOf:string,now=Date.now()):Reply{return runGroup(db,tenant,user,asOf,'operations',now)}
export function runCustomsFinance(db:DatabaseSync,tenant:string,user:string,asOf:string,now=Date.now()):Reply{return runGroup(db,tenant,user,asOf,'customs_finance',now)}
export function runCostAudit(db:DatabaseSync,tenant:string,user:string,asOf:string,now=Date.now()):Reply{return runGroup(db,tenant,user,asOf,'cost_audit',now)}
export function getReconciliationRun(db:DatabaseSync,tenant:string,user:string,id:string):Reply{
 if(!allowed(db,tenant,user))return response(403,{error:'forbidden'});
 const r=report(db,tenant,id);if(!r)return response(404,{error:'not found'});audit(db,tenant,user,'reconciliation_read',id);return response(200,r);
}
