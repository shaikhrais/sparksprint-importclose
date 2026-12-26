// Local, fixture-only release candidate packaging. No hosting, credentials, external uploads or deployment.
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {SCHEMAS} from './contract.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
const MANIFEST='staging-manifest.json';
const FILES=Object.freeze([
 'AGENTS.md','README.md','package.json','requirements-fixture.txt','src/document-worker.py','src/ocr-worker.py',
 'portal/index.html','portal/app.js','portal/icons.js','portal/favicon.svg','portal/favicon.ico','portal/favicon-32.png','portal/apple-touch-icon.png','portal/manifest.webmanifest','portal/sw.js','portal/pwa-register.js','portal/pwa-icon-192.png','portal/pwa-icon-512.png','portal/pwa-icon-maskable.png','portal/pwa-touch.png','portal/onboarding.js','portal/operations.js','portal/evidence-requests.js','portal/ocr-review.js','portal/exceptions.js','portal/review-exports.js','portal/reconciliation-jobs.js','portal/style.css','portal/made-in-canada.webp','portal/port-illustration.png','portal/document-illustration.png','portal/integration-illustration.png','portal/components.js','portal/service-planner.js','portal/pilot-scope.js','portal/knowledge-bank.js','portal/cad-field-map-overview.svg','portal/cad-field-map-lines.svg','docs/TRADE-KNOWLEDGE-BANK.md','docs/MASTER-DOCUMENT-REGISTER.md','tests/knowledge-bank.test.ts',
 ...['0001_foundation','0002_ingestion','0003_mapping','0004_reconciliation','0005_cost_audit','0006_portal_reviews','0007_portal_publication','0008_ocr_intake','0009_ocr_versions','0010_exception_workflow','0011_review_exports','0012_reconciliation_jobs','0013_onboarding','0014_evidence_requests','0015_pilot_scope','0016_controlled_portal','0017_controlled_job_scope'].map(x=>'migrations/'+x+'.sql'),
 ...['check','connector-rehearsal','connectors','contract','csv','document-import','document-rehearsal','fixture-storage','exceptions','evidence-requests','generate','identity','ingestion','mapping','ocr-import','ocr-rehearsal','ocr-review','onboarding','operations','pilot-rehearsal','pilot','pilot-scope','portal','portal-contract','reconciliation','store','review-exports','reconciliation-jobs','stored-zip','staging-package','transaction','rules/cost-audit','rules/customs-finance','rules/operations','rules/procurement'].map(x=>'src/'+x+'.ts'),
 ...['connector-rehearsal','document-rehearsal','fixture-backup','identity-rehearsal','ocr-rehearsal','pilot-rehearsal','portal-browser','workspace-context-browser','pilot-scope-browser','controlled-portal-browser','production-gate','staging-rehearsal'].map(x=>'qa/'+x+'.mjs'),
 'qa/production-gates.json','qa/build-static-preview.mjs','qa/preview-replay.mjs','qa/preview-ui.js','qa/static-preview-browser.mjs','docs/openapi.json',
 ...['connectors','contract','cost-audit','cross-layer-regression','customs-finance','document-import','foundation','identity','ingestion','mapping','ocr-import','ocr-review','ocr-intake','ocr-versions','exceptions','evidence-requests','final-pilot-handover','review-exports','reconciliation-jobs','onboarding','operations-health','operations','pilot','portal','portal-contract','procurement','readiness','release-qualification','staging','preview-replay','workspace-context','pilot-scope','controlled-portal','controlled-jobs'].map(x=>'tests/'+x+'.test.ts'),
 'fixtures/expected.json',
 ...['clean','exception'].flatMap(n=>['manifest.json','packet.json',...Object.keys(SCHEMAS).map(d=>d+'.csv')].map(f=>'fixtures/'+n+'/'+f)),
 ...['SOURCE-CONTRACT','WORK-ORDERS','W02-FOUNDATION','W03-INGESTION','W04-MAPPING','W05-PROCUREMENT','W06-OPERATIONS','W07-CUSTOMS-FINANCE','W08-COST-AUDIT','W09-PORTAL','W10-READINESS','W11-PILOT','W12-INTEGRATIONS','W13-STAGING','W14-IDENTITY','W15-DOCUMENT-IMPORT','W16-OCR','W17-OCR-REVIEW','W18-OCR-INTAKE','W19-OCR-VERSIONS','W20-EXCEPTIONS','W21-REVIEW-EXPORTS','W22-RECONCILIATION-JOBS','W23-PORTAL-API','W03-A-ONBOARDING','W09-A-OPERATIONS','W09-B-EVIDENCE','W09-C-WORKSPACE-CONTEXT','W09-D-PILOT-SCOPE','W09-E-CONTROLLED-PORTAL','W09-F-CONTROLLED-JOBS','W08-A-REGRESSION','W10-A-QUALIFICATION','W11-A-HANDOVER'].map(x=>'docs/'+x+'.md')
].sort());
const allowed=new Set([...FILES,MANIFEST]);
const dirs=new Set<string>();for(const file of FILES){let p=dirname(file);while(p!=='.'){dirs.add(p);p=dirname(p)}}
function fail(code:string):never{throw Error(code)}
function regular(base:string,path:string){
 let cur=base;const parts=path.split('/');
 for(const [i,p] of parts.entries()){
  cur=join(cur,p);const st=lstatSync(cur);
  if(st.isSymbolicLink()||(i===parts.length-1?!st.isFile():!st.isDirectory()))fail('UNSAFE_PACKAGE_PATH');
 }
 return cur;
}
function inventory(base:string,rel=''):string[]{
 const files:string[]=[];
 const folder=rel?join(base,rel):base;
 const stat=lstatSync(folder);if(stat.isSymbolicLink()||!stat.isDirectory())fail('UNSAFE_PACKAGE_PATH');
 for(const name of readdirSync(folder)){
  const path=rel?rel+'/'+name:name,s=lstatSync(join(base,path));
  if(s.isSymbolicLink())fail('UNSAFE_PACKAGE_PATH');
  if(s.isDirectory()){if(!dirs.has(path))fail('UNEXPECTED_PACKAGE_PATH');files.push(...inventory(base,path))}
  else{if(!s.isFile()||!allowed.has(path))fail('UNEXPECTED_PACKAGE_PATH');files.push(path)}
 }
 return files.sort();
}
type Entry={path:string,sha256:string,bytes:number};
function entries(base:string):Entry[]{return FILES.map(path=>{const data=readFileSync(regular(base,path));if(data.byteLength>1_048_576)fail('PACKAGE_FILE_LIMIT');return {path,sha256:digest(data),bytes:data.byteLength}})}
function manifest(files:Entry[]){return {schema:1,mode:'SYNTHETIC_LOCAL_ONLY',live_access:false,files}}
export function createStagingCandidate(destination:string){
 if(process.env.NODE_ENV==='production')fail('PRODUCTION_PACKAGE_DISABLED');
 const dest=resolve(destination);
 // Exclusive creation: never reuse, overwrite, or remove an existing directory.
 mkdirSync(dest,{mode:0o700});
 try{
  for(const file of FILES){const data=readFileSync(regular(root,file));if(data.byteLength>1_048_576)fail('PACKAGE_FILE_LIMIT');mkdirSync(dirname(join(dest,file)),{recursive:true,mode:0o700});writeFileSync(join(dest,file),data,{flag:'wx',mode:0o600})}
  const raw=JSON.stringify(manifest(entries(dest)),null,2)+'\n';
  writeFileSync(join(dest,MANIFEST),raw,{flag:'wx',mode:0o600});
  const sha256=digest(raw);verifyStagingCandidate(dest,sha256);
  return {path:dest,sha256,file_count:FILES.length};
 }catch(e){rmSync(dest,{recursive:true,force:true});throw e}
}
export function verifyStagingCandidate(destination:string,expectedSha:string){
 if(!/^[a-f0-9]{64}$/.test(expectedSha))fail('MANIFEST_DIGEST_REQUIRED');
 const dest=resolve(destination);
 const actual=inventory(dest);
 if(JSON.stringify(actual)!==JSON.stringify([...allowed].sort()))fail('PACKAGE_INCOMPLETE');
 const actualRaw=readFileSync(regular(dest,MANIFEST));if(actualRaw.byteLength>1_048_576||digest(actualRaw)!==expectedSha)fail('MANIFEST_DIGEST_MISMATCH');
 const expectedRaw=JSON.stringify(manifest(entries(dest)),null,2)+'\n';
 if(!actualRaw.equals(Buffer.from(expectedRaw)))fail('PACKAGE_CONTENT_MISMATCH');
 return {verified:true,sha256:expectedSha,file_count:FILES.length,mode:'SYNTHETIC_LOCAL_ONLY'};
}
