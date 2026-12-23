// W21 synthetic customer release and receipt. No external transfer, raw records, or financial approval.
import type {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {transaction} from './transaction.ts';
import {LAYERS,SCHEMAS,type Dataset} from './contract.ts';
import type {Evidence,Finding,Coverage} from './rules/procurement.ts';
import {storedZip} from './stored-zip.ts';
const sha=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const GROUPS=['procurement','operations','customs_finance','cost_audit'] as const;
const NOTICE='Synthetic sample only. Candidates and review progress are not confirmed errors, recoveries, compliance determinations, accounting approvals or audit opinions. Missing evidence may remain even when no candidate is present.';
const SCOPE={'TENANT-DEMO-A':{name:'Northline Imports (fictional)',admin:'PORTAL_ADMIN_A',customer:'ALICE'},'TENANT-DEMO-B':{name:'Maple Harbour Trading (fictional)',admin:'PORTAL_ADMIN_B',customer:'BOB'}} as const;
type Tenant=keyof typeof SCOPE;
type Ref={issue_id:string,version:number};
type SourceRef=Evidence&{body_sha256:string};
type State='open'|'in_review'|'needs_evidence'|'reviewed';
const STATES=['open','in_review','needs_evidence','reviewed'] as const;
type SafeEvidence={dataset:Dataset,source_sha256:string,source_row:number,revision:number};
type SafeFinding={issue_id:string,rule_code:string,layer:Finding['layer'],severity:Finding['severity'],title:string,condition:string,recommended_action:string,review_state:State,nominal?:Finding['nominal'],evidence:SafeEvidence[]};
type Cost={shipment_id:string,sku:string,uom:string,state:string,currency:string,accepted_qty:string|null,total_minor:string|null,unit_cost_minor:string|null,blocking_reasons:string[],review_reasons:string[]};
type Snapshot={schema_version:1,fixture_only:true,customer:string,publication_id:number,as_of:string,notice:string,runs:{rule_group:string,rule_version:string,snapshot_sha256:string}[],summary:{candidate_count:number,high_priority:number,reviewed:number,awaiting_review:number},layers:{layer:string,label:string,state:string,records:number,candidate_count:number,note:string}[],findings:SafeFinding[],landed_costs:Cost[],sources:{dataset:Dataset,source_sha256:string,record_count:number}[]};
type ExportRow={id:number,tenant_id:string,publication_id:number,snapshot_json:string,snapshot_sha:string,refs_json:string,approval_sha:string,released_by:string,created_ms:number};
export class ReviewExportError extends Error{status:number;constructor(status:number,code:string){super(code);this.status=status}}
const fail=(status:number,code:string):never=>{throw new ReviewExportError(status,code)};
const validHash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const safeId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
function actor(db:DatabaseSync,t:string,a:string,mode:'admin'|'customer'|'either'){
 const scope=SCOPE[t as Tenant];if(!scope||!(mode==='admin'?a===scope.admin:mode==='customer'?a===scope.customer:a===scope.admin||a===scope.customer)||!db.prepare("SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND m.role='customer_admin' AND m.enabled=1 AND u.enabled=1 AND t.fixture_only=1").get(t,a))fail(403,'REVIEW_EXPORT_FORBIDDEN');
}
const latestPub=(db:DatabaseSync,t:string)=>db.prepare('SELECT max(id) AS id FROM portal_publications WHERE tenant_id=?').get(t)?.id as number|null;
const evidenceKey=(e:Evidence)=>JSON.stringify([e.dataset,e.row_key,e.revision,e.source_id,e.source_row,e.source_sha256]);
const redacted=(e:Evidence):SafeEvidence=>({dataset:e.dataset,source_sha256:e.source_sha256,source_row:e.source_row,revision:e.revision});
function build(db:DatabaseSync,t:string,pubId:number,refs?:Ref[]){
 const scope=SCOPE[t as Tenant];if(!scope)fail(404,'NOT_FOUND');
 const p=db.prepare('SELECT * FROM portal_publications WHERE tenant_id=? AND id=?').get(t,pubId);
 if(!p||!db.prepare('SELECT 1 FROM exception_publications WHERE tenant_id=? AND publication_id=?').get(t,pubId))fail(409,'REPORT_NOT_READY');
 const findings:SafeFinding[]=[],coverage:Coverage[]=[],runs:Snapshot['runs']=[],sources=new Map<string,Snapshot['sources'][number]>();
 const selected=refs??db.prepare("SELECT issue_id,version FROM exception_events e WHERE tenant_id=? AND publication_id=? AND version=(SELECT max(x.version) FROM exception_events x WHERE x.tenant_id=e.tenant_id AND x.issue_id=e.issue_id AND x.publication_id=e.publication_id) AND state!='not_in_current_report' ORDER BY issue_id").all(t,pubId) as unknown as Ref[];
 if(!Array.isArray(selected)||selected.length>1000||selected.some(x=>!x||Object.keys(x).length!==2||typeof x.issue_id!=='string'||!/^[a-f0-9]{32}$/.test(x.issue_id)||!safeId(x.version)))fail(422,'INVALID_REVIEW_REFS');
 const byIssue=new Map(selected.map(r=>[r.issue_id,r.version]));if(byIssue.size!==selected.length)fail(422,'DUPLICATE_REVIEW_REF');
 const costs:Cost[]=[];
 for(const g of GROUPS){
  const runId=String(p[g+'_id']),run=db.prepare('SELECT * FROM reconciliation_runs WHERE tenant_id=? AND id=? AND rule_group=? AND as_of=?').get(t,runId,g,String(p.as_of));
  if(!run||!validHash(run.snapshot_sha)||sha(String(run.snapshot_json))!==run.snapshot_sha)fail(422,'INVALID_REPORT_SNAPSHOT');
  runs.push({rule_group:g,rule_version:String(run.rule_version),snapshot_sha256:String(run.snapshot_sha)});
  const sourceRows=JSON.parse(String(run.snapshot_json)) as SourceRef[];
  if(!Array.isArray(sourceRows)||sourceRows.length>10000)fail(422,'SOURCE_REF_LIMIT');
  const keys=new Set<string>();
  for(const e of sourceRows){
   if(!Object.hasOwn(SCHEMAS,e.dataset)||!validHash(e.source_sha256)||!validHash(e.body_sha256)||!safeId(e.source_row)||!safeId(e.revision))fail(422,'INVALID_SOURCE_REF');
   const row=db.prepare('SELECT r.body,s.sha256 FROM canonical_rows r JOIN source_files s ON s.tenant_id=r.tenant_id AND s.id=r.source_id AND s.dataset=r.dataset WHERE r.tenant_id=? AND r.dataset=? AND r.row_key=? AND r.revision=? AND r.source_id=? AND r.source_row=?').get(t,e.dataset,e.row_key,e.revision,e.source_id,e.source_row);
   if(!row||row.sha256!==e.source_sha256||sha(String(row.body))!==e.body_sha256)fail(422,'SOURCE_EVIDENCE_MISMATCH');
   const k=evidenceKey(e);if(keys.has(k))fail(422,'DUPLICATE_SOURCE_REF');keys.add(k);
   if(g==='cost_audit'){
    const k=JSON.stringify([e.dataset,e.source_sha256]),prev=sources.get(k);
    if(prev)prev.record_count++;else sources.set(k,{dataset:e.dataset,source_sha256:e.source_sha256,record_count:1});
   }
  }
  const reportFindings=db.prepare('SELECT * FROM reconciliation_findings WHERE tenant_id=? AND run_id=? ORDER BY rule_code,issue_id').all(t,runId);
  if(reportFindings.length!==run.finding_count)fail(422,'REPORT_COUNT_MISMATCH');
  for(const r of reportFindings){
   const f=JSON.parse(String(r.finding_json)) as Finding,version=byIssue.get(f.issue_id);
   const e=version?db.prepare('SELECT state,finding_sha FROM exception_events WHERE tenant_id=? AND issue_id=? AND version=? AND publication_id=? AND run_id=?').get(t,f.issue_id,version,pubId,runId):undefined;
   if(!e||e.finding_sha!==sha(String(r.finding_json))||!STATES.includes(e.state as State)||f.issue_id!==r.issue_id||f.rule_code!==r.rule_code||f.layer!==r.layer||f.severity!==r.severity||f.status!=='candidate_review'||!Array.isArray(f.evidence)||!f.evidence.every(x=>keys.has(evidenceKey(x))))fail(422,'FINDING_EVIDENCE_MISMATCH');
   byIssue.delete(f.issue_id);
   // Explicit allowlist: no row key, source ID, actor, reviewer assignment, raw body, original scan, or observations.
   findings.push({issue_id:f.issue_id,rule_code:f.rule_code,layer:f.layer,severity:f.severity,title:f.title,condition:f.condition,recommended_action:f.action,review_state:e.state as State,...(f.nominal?{nominal:{minor_units:f.nominal.minor_units,currency:f.nominal.currency,basis:f.nominal.basis}}:{}),evidence:f.evidence.map(redacted)});
  }
  const c=JSON.parse(String(run.coverage_json)) as Coverage[];if(!Array.isArray(c))fail(422,'INVALID_COVERAGE');coverage.push(...c);
  if(g==='cost_audit'){
   const o=JSON.parse(String(run.outputs_json));if(!o||!Array.isArray(o.landed_costs)||o.overall_candidate_count!==findings.length)fail(422,'INVALID_COST_ROLLUP');
   for(const c of o.landed_costs)costs.push({shipment_id:c.shipment_id,sku:c.sku,uom:c.uom,state:c.state,currency:c.currency,accepted_qty:c.accepted_qty,total_minor:c.total_minor,unit_cost_minor:c.unit_cost_minor,blocking_reasons:[...c.blocking_reasons],review_reasons:[...c.review_reasons]});
  }
 }
 if(byIssue.size||findings.length!==selected.length||coverage.length!==LAYERS.length||new Set(coverage.map(c=>c.layer)).size!==LAYERS.length)fail(422,'REVIEW_COVERAGE_MISMATCH');
 const layers=LAYERS.map(([layer,label])=>{const c=coverage.find(c=>c.layer===layer);if(!c)fail(422,'MISSING_SERVICE_LAYER');return {layer,label,state:c.state,records:c.records,candidate_count:findings.filter(f=>f.layer===layer).length,note:c.note}});
 const reviewed=findings.filter(f=>f.review_state==='reviewed').length;
 const snapshot:Snapshot={schema_version:1,fixture_only:true,customer:scope.name,publication_id:pubId,as_of:String(p.as_of),notice:NOTICE,runs,summary:{candidate_count:findings.length,high_priority:findings.filter(f=>f.severity==='high').length,reviewed,awaiting_review:findings.length-reviewed},layers,findings,landed_costs:costs,sources:[...sources.values()].sort((a,b)=>(a.dataset+' '+a.source_sha256).localeCompare(b.dataset+' '+b.source_sha256))};
 const json=JSON.stringify(snapshot),refsJson=JSON.stringify(selected.map(r=>({issue_id:r.issue_id,version:r.version})).sort((a,b)=>a.issue_id.localeCompare(b.issue_id)));
 if(Buffer.byteLength(json)>1048576||Buffer.byteLength(refsJson)>1048576)fail(413,'EXPORT_LIMIT');
 return {snapshot,json,refsJson,snapshot_sha:sha(json),approval_sha:sha(JSON.stringify([json,refsJson]))};
}
function readExport(db:DatabaseSync,t:string,id:unknown){
 if(!safeId(id))fail(400,'INVALID_EXPORT_ID');
 const r=db.prepare('SELECT * FROM review_exports WHERE tenant_id=? AND id=?').get(t,id) as unknown as ExportRow|undefined;
 if(!r)fail(404,'NOT_FOUND');return r;
}
function checked(db:DatabaseSync,r:ExportRow){
 const built=build(db,r.tenant_id,r.publication_id,JSON.parse(r.refs_json));
 if(built.json!==r.snapshot_json||built.refsJson!==r.refs_json||built.snapshot_sha!==r.snapshot_sha||built.approval_sha!==r.approval_sha||SCOPE[r.tenant_id as Tenant]?.admin!==r.released_by)fail(422,'EXPORT_INTEGRITY_MISMATCH');
 return built.snapshot;
}
function metadata(db:DatabaseSync,r:ExportRow,currentApproval:string|null){
 const snapshot=JSON.parse(r.snapshot_json) as Snapshot;
 return {id:r.id,publication_id:r.publication_id,as_of:snapshot.as_of,created_ms:r.created_ms,snapshot_sha256:r.snapshot_sha,summary:snapshot.summary,current:r.approval_sha===currentApproval,acknowledged:!!db.prepare('SELECT 1 FROM review_export_receipts WHERE tenant_id=? AND export_id=?').get(r.tenant_id,r.id)};
}
function current(db:DatabaseSync,t:string){const id=latestPub(db,t);return id===null?null:build(db,t,id)}
export function reviewExportList(db:DatabaseSync,t:string,a:string){
 actor(db,t,a,'either');const cur=current(db,t);
 const rows=db.prepare('SELECT * FROM review_exports WHERE tenant_id=? ORDER BY id DESC LIMIT 50').all(t) as unknown as ExportRow[];
 return {fixture_only:true,exports:rows.map(r=>{checked(db,r);return metadata(db,r,cur?.approval_sha??null)})};
}
export function reviewExportPreview(db:DatabaseSync,t:string,a:string){
 actor(db,t,a,'admin');const cur=current(db,t);if(!cur)return {fixture_only:true,ready:false};
 const prior=db.prepare('SELECT id FROM review_exports WHERE tenant_id=? AND publication_id=? AND approval_sha=?').get(t,cur.snapshot.publication_id,cur.approval_sha);
 return {fixture_only:true,ready:true,snapshot:cur.snapshot,snapshot_sha256:cur.snapshot_sha,approval_sha256:cur.approval_sha,released_id:prior?.id??null};
}
export function releaseReviewExport(db:DatabaseSync,t:string,a:string,pub:unknown,digest:unknown,now=Date.now()){
 actor(db,t,a,'admin');if(!safeId(pub)||!validHash(digest))fail(400,'INVALID_RELEASE_REQUEST');
 return transaction(db,()=>{
  const cur=current(db,t);if(!cur||cur.snapshot.publication_id!==pub||cur.approval_sha!==digest)fail(409,'STALE_REVIEW_PREVIEW');
  const prior=db.prepare('SELECT * FROM review_exports WHERE tenant_id=? AND publication_id=? AND approval_sha=?').get(t,pub,digest) as unknown as ExportRow|undefined;
  if(prior){checked(db,prior);return {...metadata(db,prior,cur.approval_sha),duplicate:true}}
  const id=Number(db.prepare('INSERT INTO review_exports(tenant_id,publication_id,snapshot_json,snapshot_sha,refs_json,approval_sha,released_by,created_ms) VALUES(?,?,?,?,?,?,?,?)').run(t,pub,cur.json,cur.snapshot_sha,cur.refsJson,digest,a,now).lastInsertRowid);
  db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,? ,?,'allowed')").run(t,a,'fixture_review_export_released',String(id));
  return {...metadata(db,readExport(db,t,id),cur.approval_sha),duplicate:false};
 });
}
export function reviewExportItem(db:DatabaseSync,t:string,a:string,id:unknown){
 actor(db,t,a,'either');const r=readExport(db,t,id),snapshot=checked(db,r);
 return {...metadata(db,r,current(db,t)?.approval_sha??null),snapshot};
}
export function acknowledgeReviewExport(db:DatabaseSync,t:string,a:string,id:unknown,digest:unknown,now=Date.now()){
 actor(db,t,a,'customer');if(!validHash(digest))fail(400,'INVALID_RECEIPT_DIGEST');
 return transaction(db,()=>{
  const r=readExport(db,t,id);checked(db,r);if(r.snapshot_sha!==digest)fail(409,'STALE_RECEIPT_DIGEST');
  const changes=db.prepare('INSERT INTO review_export_receipts VALUES(?,?,?,?,?) ON CONFLICT(tenant_id,export_id) DO NOTHING').run(t,r.id,a,digest,now).changes;
  if(changes)db.prepare("INSERT INTO audit_events(tenant_id,actor_id,operation,target_id,outcome) VALUES(?,?,?,?,'allowed')").run(t,a,'fixture_review_export_receipt',String(r.id));
  return {id:r.id,acknowledged:true,duplicate:!changes,notice:'Receipt acknowledgement only; no approval of findings or balances.'};
 });
}
const esc=(v:unknown)=>String(v??'Unavailable').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const words=(v:unknown)=>String(v??'Unavailable').replaceAll('_',' ');
function money(minor:string|null,currency:string){if(minor===null)return 'Unavailable';const n=BigInt(minor),a=n<0n?-n:n;return currency+' '+(n<0n?'-':'')+(a/100n).toString()+'.'+String(a%100n).padStart(2,'0')}
function html(r:ExportRow,s:Snapshot){
 const table=(headers:string[],rows:unknown[][])=>'<table><thead><tr>'+headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>ImportClose Canada review report</title><style>body{font:15px/1.5 system-ui,sans-serif;color:#172b3b;max-width:1000px;margin:24px auto;padding:0 20px}h1,h2{color:#146458}h2{margin-top:32px}h3{margin-bottom:4px}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{text-align:left;border:1px solid #dce4e9;padding:8px;overflow-wrap:anywhere;vertical-align:top}th{background:#e2f2ed}small,code{overflow-wrap:anywhere}article{break-inside:avoid;border-bottom:1px solid #dce4e9;padding:10px 0}.notice{background:#fff3dc;padding:12px}@media print{body{margin:0;padding:0}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body><header><strong>IMPORTCLOSE CANADA · SPARK SPRINT MEDIA INC.</strong><h1>Customer review report</h1><p>'+esc(s.customer)+' · Publication '+s.publication_id+' · As of '+esc(s.as_of)+'</p><p>Approved sample release '+r.id+' · '+esc(new Date(r.created_ms).toISOString())+'</p><p><small>Evidence JSON SHA-256: <code>'+esc(r.snapshot_sha)+'</code></small></p></header><p class="notice">'+esc(s.notice)+'</p><h2>Review summary</h2>'+
 table(['Candidates','High priority','Reviewed','Awaiting review'],[[s.summary.candidate_count,s.summary.high_priority,s.summary.reviewed,s.summary.awaiting_review]])+
 '<h2>Ten service layers</h2>'+table(['Service layer','Coverage','Records','Candidates'],s.layers.map(l=>[l.label,words(l.state),l.records,l.candidate_count]))+
 '<h2>Candidate verification</h2>'+(s.findings.length?s.findings.map(f=>'<article><h3>'+esc(f.title)+'</h3><p>'+esc(f.rule_code)+' · '+esc(words(f.severity))+' · '+esc(words(f.review_state))+'</p><p>'+esc(f.condition)+'</p><p><strong>Next check:</strong> '+esc(f.recommended_action)+'</p>'+(f.nominal?'<p>Nominal candidate amount: '+esc(money(f.nominal.minor_units,f.nominal.currency))+' · '+esc(f.nominal.basis)+'</p>':'')+'<small>Evidence references: '+esc(f.evidence.length)+' · Issue '+esc(f.issue_id)+' (details in evidence.json)</small></article>').join(''):'<p>No candidates in this snapshot. This does not establish complete evidence or compliance.</p>')+
 '<h2>Landed cost (policy-based estimate)</h2>'+table(['Shipment / SKU','State','Accepted quantity','Recorded cost','Per accepted unit'],s.landed_costs.map(c=>[c.shipment_id+' / '+c.sku,words(c.state),(c.accepted_qty??'Unavailable')+' '+c.uom,money(c.total_minor,c.currency),money(c.unit_cost_minor,c.currency)]))+
 '<h2>Source evidence manifest</h2><p>Only source digests, normalized row positions and revisions are included in the companion JSON. Original documents and raw financial records are excluded.</p>'+table(['Dataset','Records','SHA-256'],s.sources.map(x=>[words(x.dataset),x.record_count,x.source_sha256]))+'<footer><p>Review states are frozen at release. Acknowledgment is receipt only.</p></footer></body></html>';
}
export function reviewExportDownload(db:DatabaseSync,t:string,a:string,id:unknown,format:unknown){
 actor(db,t,a,'either');const r=readExport(db,t,id),s=checked(db,r),prefix='importclose-review-'+r.id;
 if(format==='json')return {filename:prefix+'.json',type:'application/json; charset=utf-8',bytes:Buffer.from(r.snapshot_json)};
 if(format!=='html'&&format!=='zip')fail(400,'INVALID_EXPORT_FORMAT');
 const report=Buffer.from(html(r,s)),evidence=Buffer.from(r.snapshot_json);
 if(format==='html')return {filename:prefix+'.html',type:'text/html; charset=utf-8',bytes:report};
 const checksums=Buffer.from(sha(report)+'  report.html\n'+sha(evidence)+'  evidence.json\n');
 return {filename:prefix+'.zip',type:'application/zip',bytes:storedZip([['report.html',report],['evidence.json',evidence],['checksums.sha256',checksums]])};
}
export function validateReviewExportStorage(db:DatabaseSync){
 if(Number(db.prepare('PRAGMA user_version').get()?.user_version)<11)return;
 for(const r of db.prepare('SELECT * FROM review_exports ORDER BY id').all() as unknown as ExportRow[])checked(db,r);
 for(const r of db.prepare('SELECT r.*,e.snapshot_sha AS released_sha FROM review_export_receipts r JOIN review_exports e ON e.tenant_id=r.tenant_id AND e.id=r.export_id').all())if(r.snapshot_sha!==r.released_sha||r.actor_id!==SCOPE[String(r.tenant_id) as Tenant]?.customer)fail(422,'RECEIPT_INTEGRITY_MISMATCH');
}
