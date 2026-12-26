// Reproducible public synthetic staging assets. No deploy or external network.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPortal} from '../src/portal.ts';
import {parseCsv} from '../src/csv.ts';
import {SCHEMAS} from '../src/contract.ts';
import {PROVIDERS,DATE} from '../src/connectors.ts';
import {runConnectorRehearsal} from '../src/connector-rehearsal.ts';
import {validateFixtureStorage} from '../src/fixture-storage.ts';
import {createPreviewReplay} from './preview-replay.mjs';
import {makeFixtureScan,prepareScan,getScanImage} from '../src/ocr-import.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const outArg=process.argv[2];assert.ok(outArg&&process.argv.length===3,'Supply a fresh output directory');
assert.notEqual(process.env.NODE_ENV,'production');
const out=resolve(outArg);
const hash=b=>createHash('sha256').update(b).digest('hex');
const p=createPortal(false);
await new Promise((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
const base='http://127.0.0.1:'+p.server.address().port;
const cookies={},payload={asOf:DATE,phases:{},actions:{},integrations:{},sourceRows:{},scans:{}};
const scanAssets=new Map();
async function call(path,persona,body){
 const headers={Cookie:cookies[persona]??''};if(body!==undefined){headers.Origin=base;headers['Content-Type']='application/json'}
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const j=await r.json();assert.equal(r.status,200,path+': '+JSON.stringify(j));
 if(path==='/api/session')cookies[persona]=r.headers.get('set-cookie').split(';')[0];
 return j;
}
const scope=q=>({expected_version:q.version,scope_sha256:q.scope_sha256});
async function snapshot(suffix){
 const result={};
 for(const role of ['admin','customer']){
  const persona=role+'-'+suffix,m=result[role]={};
  async function grab(path){m[path]=await call(path,persona);return m[path]}
  for(const path of ['/api/dashboard','/api/evidence-requests','/api/operations','/api/onboarding','/api/publications','/api/ocr/queue','/api/exceptions','/api/review-exports'])await grab(path);
  for(const v of m['/api/publications'].publications)await grab('/api/publication?id='+encodeURIComponent(v.id));
  for(const v of m['/api/review-exports'].exports)await grab('/api/review-exports/item?id='+encodeURIComponent(v.id));
  if(role==='admin'){
   await grab('/api/review-exports/preview');await grab('/api/jobs');
   for(const j of m['/api/jobs'].jobs)await grab('/api/jobs/history?id='+encodeURIComponent(j.id));
   for(const run of m['/api/dashboard'].reports)for(const f of run.findings){
    await grab('/api/evidence?run_id='+encodeURIComponent(run.run_id)+'&issue_id='+encodeURIComponent(f.issue_id));
    await grab('/api/exceptions/history?issue_id='+encodeURIComponent(f.issue_id));
   }
  }else assert.equal(m['/api/dashboard'].sources,undefined);
 }
 return result;
}
try{
 const rehearsal=runConnectorRehearsal();assert.equal(rehearsal.fixture_only,true);assert.equal(rehearsal.live_admission.allowed,false);
 for(const suffix of ['a','b']){
  const a='admin-'+suffix,c='customer-'+suffix,fixture=suffix==='a'?'exception':'clean';
  for(const persona of [a,c])await call('/api/session',persona,{persona});
  const phases=payload.phases[suffix]=[],actions=payload.actions[suffix]={};
  const integration=rehearsal.results.find(r=>r.fixture===fixture);
  assert.ok(integration.source_hashes_verified&&integration.source_lineage_verified&&integration.tenant_isolation_verified&&integration.duplicate_uploads===16&&integration.duplicate_promotion&&integration.duplicate_runs);
  payload.integrations[suffix]={provider_families:integration.provider_families,source_files:integration.source_files,canonical_rows:integration.canonical_rows,pages:integration.pages,providers:Object.entries(PROVIDERS).map(([name,datasets])=>({name,datasets}))};
  payload.scans[suffix]=['invoices','receipts','customs'].map(dataset=>{const scan=prepareScan(makeFixtureScan(fixture,dataset)),filename='sample-scan-'+suffix+'-'+dataset+'.png',bytes=getScanImage(scan);assert.equal(hash(bytes),scan.receipt.image_sha);scanAssets.set(filename,bytes);return {dataset,filename,fields:scan.receipt.fields.map(({label,text,confidence,state})=>({label,text,confidence,state})),imageSha:scan.receipt.image_sha};});
  payload.sourceRows[suffix]=Object.keys(SCHEMAS).map(dataset=>{const filename=dataset+'.csv';const parsed=parseCsv(readFileSync(join(root,'fixtures',fixture,filename)));return {dataset,filename,headers:parsed.headers,rows:parsed.rows}});
  let q=await call('/api/onboarding/propose',a,{expected_version:0});q=await call('/api/onboarding/authorize',c,{...scope(q),confirm:true});q=await call('/api/onboarding/accept',a,{...scope(q),confirm:true});
  phases.push(await snapshot(suffix));assert.equal(phases[0].admin['/api/dashboard'].progress.staged,0);
  q=await call('/api/onboarding/intake',a,scope(q));assert.equal(q.intake_verified,true);
  actions['/api/stage']=await call('/api/stage',a,{});phases.push(await snapshot(suffix));
  actions['/api/promote']=await call('/api/promote',a,{});phases.push(await snapshot(suffix));
  actions['/api/reconcile']=await call('/api/reconcile',a,{as_of:DATE});
  const dash=await call('/api/dashboard',a),roll=dash.reports.find(r=>r.rule_group==='cost_audit').outputs;
  assert.equal(roll.overall_candidate_count,suffix==='a'?9:0);assert.equal(roll.landed_costs[0].total_minor,suffix==='a'?'2311000':'1656000');assert.equal(dash.layers.length,10);
  if(suffix==='a'){
   const x=(await call('/api/evidence-requests',a)).candidates.find(v=>v.datasets.length);let r=await call('/api/evidence-requests/create',a,{issue_id:x.issue_id,expected_version:x.version,dataset:x.datasets[0],kind:'confirm_record'});r=await call('/api/evidence-requests/respond',c,{id:r.id,expected_version:r.version,response:'correction_needed'});await call('/api/evidence-requests/close',a,{id:r.id,expected_version:r.version});
   const run=dash.reports.find(r=>r.findings.length),f=run.findings[0];await call('/api/review',a,{run_id:run.run_id,issue_id:f.issue_id,state:'reviewed'});
  }
  const pub=(await call('/api/publications',a)).publications[0],pre=await call('/api/review-exports/preview',a),approved=await call('/api/review-exports/release',a,{publication_id:pub.id,approval_sha256:pre.approval_sha256});await call('/api/review-exports/ack',c,{export_id:approved.id,snapshot_sha256:approved.snapshot_sha256});
  const jobs=await call('/api/jobs',a);await call('/api/jobs/enqueue',a,{request_id:randomUUID(),mode:'dry_run',as_of:DATE,due_ms:jobs.server_ms});await call('/api/jobs/tick',a,{});
  phases.push(await snapshot(suffix));
  assert.deepEqual(phases.map(v=>[v.admin['/api/dashboard'].progress.staged,v.admin['/api/dashboard'].progress.promoted,v.admin['/api/dashboard'].progress.reported]),[[0,0,false],[16,0,false],[16,16,false],[16,16,true]]);
 }
 validateFixtureStorage(p.db);
}finally{await p.close()}
const read=f=>readFileSync(join(root,'portal',f),'utf8');
const safe=JSON.stringify(payload).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
let html=read('index.html').replace('<html lang="en">','<html lang="en" data-hosted-replay="true">');
const replay='const replayPayload='+safe+';window.fetch=('+createPreviewReplay.toString()+')(replayPayload);document.addEventListener("click",e=>{const a=e.target.closest("a[href^=\\\'/api/\\\']");if(a){e.preventDefault();document.getElementById("status").textContent="Downloads are disabled in this hosted sample replay."}},true);';
const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; worker-src 'self'; manifest-src 'self'; form-action 'none'; base-uri 'none'";
html=html.replace('<head>','<head><meta name="robots" content="noindex,nofollow,noarchive"><meta http-equiv="Content-Security-Policy" content="'+csp+'">');
html=html.replace('<link rel="stylesheet" href="/style.css">','<style>'+read('style.css')+'</style><script>'+replay+'</script>');
html=html.replace(/<script src="\/[^"]+" defer><\/script>/g,'');
const scripts=['icons.js','ocr-review.js','exceptions.js','review-exports.js','reconciliation-jobs.js','onboarding.js','operations.js','evidence-requests.js','components.js','pilot-scope.js','service-planner.js','knowledge-bank.js','app.js','pwa-register.js'];
html=html.replace('Local sample workspace','Hosted synthetic staging').replace('<main id="main" tabindex="-1">','<main id="main" tabindex="-1"><div class="demo-banner"><strong>Hosted synthetic rehearsal</strong><span>Fictional data only. Temporary changes; no live connections or authentication.</span></div>');
html=html.replace('</body>','<script>'+scripts.map(read).join('\n')+'\n'+readFileSync(join(root,'qa/preview-ui.js'),'utf8')+'\n$(\'persona\').value="admin-a";$(\'switch\').click();</script></body>');
const headers="/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Cache-Control: no-store\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Content-Security-Policy: "+csp.replace("connect-src 'none'","connect-src 'self'")+"; frame-ancestors 'none'\n/sw.js\n  Content-Type: application/javascript; charset=utf-8\n/manifest.webmanifest\n  Content-Type: application/manifest+json; charset=utf-8\n";
assert.ok(!/<script[^>]+src=/.test(html));assert.ok(!/<link[^>]+rel="stylesheet"/.test(html));assert.ok(html.includes('Hosted synthetic rehearsal'));assert.ok(!Object.values(cookies).some(c=>html.includes(c)));
mkdirSync(out,{mode:0o700});
writeFileSync(join(out,'index.html'),html,{flag:'wx'});writeFileSync(join(out,'_headers'),headers,{flag:'wx'});writeFileSync(join(out,'robots.txt'),'User-agent: *\nDisallow: /\n',{flag:'wx'});
const visualAssets=['favicon.svg','favicon.ico','favicon-32.png','apple-touch-icon.png','port-illustration.png','made-in-canada.webp','document-illustration.png','integration-illustration.png','cad-field-map-overview.svg','cad-field-map-lines.svg','manifest.webmanifest','sw.js','pwa-icon-192.png','pwa-icon-512.png','pwa-icon-maskable.png','pwa-touch.png'];
for(const f of visualAssets)copyFileSync(join(root,'portal',f),join(out,f));
for(const [f,b] of scanAssets)writeFileSync(join(out,f),b,{flag:'wx'});
console.log(JSON.stringify({synthetic_only:true,out,files:['index.html','_headers','robots.txt',...visualAssets,...scanAssets.keys()].map(name=>({name,sha256:hash(readFileSync(join(out,name)))})),phases:8,connectorFamilies:5,sourceFiles:32,canonicalRows:Object.values(payload.integrations).reduce((n,r)=>n+r.canonical_rows,0),liveConnections:false},null,2));
