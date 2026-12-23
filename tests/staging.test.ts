import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,appendFileSync,writeFileSync,readFileSync,unlinkSync,symlinkSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createStagingCandidate,verifyStagingCandidate} from '../src/staging-package.ts';
function setup(fn:(dir:string)=>void){const dir=mkdtempSync(join(tmpdir(),'ic-stage-test-'));try{fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
test('W13 deterministic isolated package and strict complete inventory',()=>setup(dir=>{
 const a=createStagingCandidate(join(dir,'a')),b=createStagingCandidate(join(dir,'b'));assert.equal(a.sha256,b.sha256);assert.ok(a.file_count>90);assert.equal(verifyStagingCandidate(a.path,a.sha256).verified,true);assert.equal(existsSync(join(a.path,'.git')),false);assert.equal(existsSync(join(a.path,'.env')),false);assert.equal(existsSync(join(a.path,'private-data')),false);
 assert.throws(()=>createStagingCandidate(a.path),/EEXIST/);assert.equal(verifyStagingCandidate(a.path,a.sha256).verified,true);
}));
test('W13 changed source or manifest cannot pass pinned digest',()=>setup(dir=>{
 const a=createStagingCandidate(join(dir,'a'));appendFileSync(join(a.path,'portal/app.js'),'// changed');assert.throws(()=>verifyStagingCandidate(a.path,a.sha256),/PACKAGE_CONTENT_MISMATCH/);
 const raw=readFileSync(join(a.path,'staging-manifest.json'),'utf8'),m=JSON.parse(raw);m.files.find(f=>f.path==='portal/app.js').sha256=createHash('sha256').update(readFileSync(join(a.path,'portal/app.js'))).digest('hex');writeFileSync(join(a.path,'staging-manifest.json'),JSON.stringify(m,null,2)+'\n');
 assert.throws(()=>verifyStagingCandidate(a.path,a.sha256),/MANIFEST_DIGEST_MISMATCH/);
}));
test('W13 missing source and unexpected content fail closed',()=>setup(dir=>{
 const a=createStagingCandidate(join(dir,'a'));unlinkSync(join(a.path,'portal/style.css'));assert.throws(()=>verifyStagingCandidate(a.path,a.sha256),/PACKAGE_INCOMPLETE/);
 const b=createStagingCandidate(join(dir,'b'));writeFileSync(join(b.path,'.env'),'test only');assert.throws(()=>verifyStagingCandidate(b.path,b.sha256),/UNEXPECTED_PACKAGE_PATH/);
 const c=createStagingCandidate(join(dir,'c'));mkdirSync(join(c.path,'private-data'));assert.throws(()=>verifyStagingCandidate(c.path,c.sha256),/UNEXPECTED_PACKAGE_PATH/);
}));
test('W13 reject symbolic links and preserve separate intact candidate',()=>setup(dir=>{
 const a=createStagingCandidate(join(dir,'a')),b=createStagingCandidate(join(dir,'b'));unlinkSync(join(a.path,'portal/style.css'));symlinkSync(join(b.path,'portal/style.css'),join(a.path,'portal/style.css'));
 assert.throws(()=>verifyStagingCandidate(a.path,a.sha256),/UNSAFE_PACKAGE_PATH/);assert.equal(verifyStagingCandidate(b.path,b.sha256).verified,true);
}));
test('W13 no production packaging and invalid digest rejected',()=>setup(dir=>{
 const before=process.env.NODE_ENV;try{process.env.NODE_ENV='production';assert.throws(()=>createStagingCandidate(join(dir,'a')),/PRODUCTION_PACKAGE_DISABLED/);assert.equal(existsSync(join(dir,'a')),false)}finally{if(before===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=before}
 assert.throws(()=>verifyStagingCandidate(dir,'untrusted'),/MANIFEST_DIGEST_REQUIRED/);
}));
