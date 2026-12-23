import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SCHEMAS,LAYERS,canonicalKey,type Dataset,type Packet} from '../src/contract.ts';
import {evaluateProcurement,type CanonicalInput,type Evidence} from '../src/rules/procurement.ts';
import {evaluateOperations} from '../src/rules/operations.ts';
import {evaluateCustomsFinance} from '../src/rules/customs-finance.ts';
import {evaluateCostAudit} from '../src/rules/cost-audit.ts';
import {collectFixtureBatch,PROVIDERS,RetryableRead} from '../src/connectors.ts';
import {runConnectorRehearsal} from '../src/connector-rehearsal.ts';
const date='2026-12-23',names=['exception','clean'] as const;
const expected=JSON.parse(readFileSync(new URL('../fixtures/expected.json',import.meta.url),'utf8'));
const ds=Object.keys(SCHEMAS) as Dataset[];
function input(name:typeof names[number]){
 const dir=new URL('../fixtures/'+name+'/',import.meta.url),packet=JSON.parse(readFileSync(new URL('packet.json',dir),'utf8')) as Packet,manifest=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'));
 const rows=Object.fromEntries(ds.map(d=>[d,packet.datasets[d].map((data,i)=>({data,evidence:{dataset:d,row_key:canonicalKey(d,data),revision:1,source_id:'FIXTURE-'+d,source_row:i+2,source_sha256:manifest.files.find((f:any)=>f.dataset===d).sha256}}))])) as CanonicalInput;
 return {tenant:packet.tenant_id,rows};
}
function evaluate(rows:CanonicalInput,t:string){return [evaluateProcurement(rows,t,date),evaluateOperations(rows,t,date),evaluateCustomsFinance(rows,t,date),evaluateCostAudit(rows,t,date)] as const}
function canonical(v:any):any{if(Array.isArray(v))return v.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v}
function shuffled(rows:CanonicalInput,seed:number){let state=seed;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state};return Object.fromEntries(ds.map(d=>{const a=[...rows[d]];for(let i=a.length-1;i>0;i--){const j=next()%(i+1);[a[i],a[j]]=[a[j],a[i]]}return [d,a]})) as CanonicalInput}
function evidenceRefs(v:any,out:Evidence[]=[]){if(v&&typeof v==='object'){if(Array.isArray(v))for(const x of v)evidenceRefs(x,out);else if('dataset' in v&&'source_sha256' in v&&'row_key' in v)out.push(v);else for(const x of Object.values(v))evidenceRefs(x,out)}return out}
test('W08.A deterministic 12 seeded permutations across both fixtures and all ten layers',()=>{
 for(const name of names){
  const {tenant,rows}=input(name),base=evaluate(rows,tenant);
  assert.deepEqual(base.flatMap(r=>r.findings.map(f=>f.rule_code)).sort(),[...expected[name].expected_issue_ids].sort());assert.equal(base[3].outputs.landed_costs[0].total_minor,String(expected[name].provisional_cost_minor));
  assert.deepEqual(base[3].outputs.layer_summary.map(l=>l.layer).sort(),LAYERS.map(l=>l[0]).sort());
  for(let seed=1;seed<=6;seed++)assert.deepEqual(canonical(evaluate(shuffled(rows,seed),tenant)),canonical(base),name+' seed '+seed);
 }
});
test('W08.A missing-data matrix never fabricates provenance and critical cost sources block valuation',()=>{
 for(const name of names){const {tenant,rows}=input(name);
  for(const removed of ds){
   const partial={...rows,[removed]:[]} as CanonicalInput,result=evaluate(partial,tenant),allowed=new Set(ds.flatMap(d=>partial[d].map(r=>JSON.stringify(canonical(r.evidence)))));
   for(const ev of evidenceRefs(result))assert.ok(allowed.has(JSON.stringify(canonical(ev))),name+' missing '+removed+' fabricated reference');
   assert.equal(result[3].outputs.layer_summary.length,10);assert.ok(result.flatMap(r=>r.findings).every(f=>f.status==='candidate_review'));
   if(['receipts','cost_policies','cost_components'].includes(removed)){for(const c of result[3].outputs.landed_costs){assert.equal(c.state,'blocked',removed);assert.equal(c.total_minor,null,removed);assert.equal(c.unit_cost_minor,null,removed)}}
  }
 }
});
test('W08.A five provider families transient faults preserve exact collected snapshots and reconcile same oracle',()=>{
 for(const name of names){
  const base=collectFixtureBatch(name),first=new Set<string>();
  const withFault=collectFixtureBatch(name,{fault:(r,n,p)=>{if(!first.has(r.provider)){first.add(r.provider);throw new RetryableRead('synthetic transient')}return p}});
  assert.deepEqual([...first].sort(),Object.keys(PROVIDERS).sort());assert.equal(withFault.retries,5);assert.equal(withFault.snapshot_sha,base.snapshot_sha);assert.deepEqual(withFault.files.map(f=>[f.dataset,f.sha256]),base.files.map(f=>[f.dataset,f.sha256]));
  const result=runConnectorRehearsal([name],{fault:(r,n,p)=>n===1&&r.dataset===PROVIDERS[r.provider][0]?(()=>{throw new RetryableRead('sample retry')})():p}).results[0];
  assert.equal(result.candidates,expected[name].expected_issue_ids.length);assert.equal(result.landed_cost_minor,String(expected[name].provisional_cost_minor));assert.equal(result.layers,10);
 }
});
test('W08.A wrong-provider page and tampered rows rejected in every connector family',()=>{
 for(const provider of Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[]){
  assert.throws(()=>collectFixtureBatch('exception',{fault:(r,n,p)=>r.provider===provider?{...p,scope:{...p.scope,provider:provider==='erp'?'warehouse':'erp'}}:p}),/INVALID_PAGE/);
  assert.throws(()=>collectFixtureBatch('clean',{fault:(r,n,p)=>r.provider===provider?{...p,rows:p.rows.map(row=>({...row,unexpected:'fixture'}))}:p}),/INVALID_PAGE_ROW/);
 }
});
