// Fresh isolated candidate, exact package verification, run actual engine in copied directory.
// All temporary candidate files are removed after the rehearsal. No deploy or browser claim.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createStagingCandidate,verifyStagingCandidate} from '../src/staging-package.ts';
const dir=mkdtempSync(join(tmpdir(),'importclose-stage-'));
try{
 const a=createStagingCandidate(join(dir,'candidate')),b=createStagingCandidate(join(dir,'rollback'));
 assert.equal(a.sha256,b.sha256);assert.deepEqual(verifyStagingCandidate(a.path,a.sha256),verifyStagingCandidate(b.path,b.sha256));
 const run=(args)=>{const result=spawnSync(process.execPath,args,{cwd:a.path,env:{PATH:process.env.PATH??'',LANG:'C.UTF-8',NODE_ENV:'test'},timeout:90000,maxBuffer:4*1024*1024,encoding:'utf8'});if(result.error||result.status!==0)throw Error('Candidate check failed: '+(result.error??result.stderr)+'\n'+result.stdout);return result.stdout};
 const check=run(['src/check.ts']),tests=run(['--test',...readdirSync(join(a.path,'tests')).filter(x=>x.endsWith('.test.ts')).map(x=>'tests/'+x)]),pilot=JSON.parse(run(['qa/pilot-rehearsal.mjs'])),connectors=JSON.parse(run(['qa/connector-rehearsal.mjs'])),identity=JSON.parse(run(['qa/identity-rehearsal.mjs'])),documents=JSON.parse(run(['qa/document-rehearsal.mjs'])),ocr=JSON.parse(run(['qa/ocr-rehearsal.mjs']));
 assert.match(check,/exception: 16 source hashes verified/);assert.match(check,/clean: 16 source hashes verified/);
 assert.match(tests,/fail 0/);assert.equal(pilot.results.length,2);assert.deepEqual(connectors.results.map(r=>r.candidates),[9,0]);assert.deepEqual(connectors.results.map(r=>r.layers),[10,10]);assert.equal(identity.live_admission.allowed,false);assert.equal(identity.membership_revocation,true);assert.deepEqual(identity.reconciliation_candidates,[9,0]);assert.equal(documents.live_admission.allowed,false);assert.deepEqual(documents.results.map(r=>r.candidates),[9,0]);assert.ok(documents.results.every(r=>r.original_lineage_verified&&r.explicit_review));assert.equal(ocr.live_admission.allowed,false);assert.deepEqual(ocr.results.map(r=>r.candidates),[9,0]);assert.ok(ocr.results.every(r=>r.source_image_lineage_verified&&r.all_fields_explicitly_reviewed));
 // Candidate verification cannot trust a manifest regenerated alongside modified content.
 const original=readFileSync(join(b.path,'portal','index.html'));
 appendFileSync(join(a.path,'portal','index.html'),'\n<!-- tamper rehearsal -->\n');
 assert.throws(()=>verifyStagingCandidate(a.path,a.sha256),/PACKAGE_CONTENT_MISMATCH/);
 assert.equal(verifyStagingCandidate(b.path,b.sha256).verified,true);assert.deepEqual(readFileSync(join(b.path,'portal','index.html')),original);
 console.log(JSON.stringify({mode:'SYNTHETIC_LOCAL_STAGING',candidate_sha256:a.sha256,files:a.file_count,isolated_copy_verified:true,source_hashes:32,test_summary:tests.split('\n').filter(l=>/ℹ (tests|pass|fail) /.test(l)),pilot_tenants:pilot.results.length,connector_candidates:connectors.results.map(r=>r.candidates),identity_rehearsal:identity.tenant_isolation&&identity.membership_revocation,document_rehearsal:documents.results.every(r=>r.original_lineage_verified),ocr_rehearsal:ocr.results.every(r=>r.source_image_lineage_verified),tampered_candidate_rejected:true,intact_copy_verified:true,browser:'SEPARATE_BROWSER_QA_REQUIRED',hosting:'NOT_DEPLOYED'},null,2));
}finally{rmSync(dir,{recursive:true,force:true})}
