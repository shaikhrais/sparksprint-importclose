import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../portal/knowledge-bank.js',import.meta.url),'utf8'),ctx);
const kb=JSON.parse(vm.runInContext('JSON.stringify(TRADE_KB)',ctx));
test('trade register uses unique types, verified-source URLs and all ten layers',()=>{
 assert.equal(new Set(kb.records.map(r=>r.id)).size,kb.records.length);
 assert.ok(kb.records.length>=35);
 const layers=new Set(kb.records.flatMap(r=>r.services));
 assert.equal(layers.size,10);
 for(const r of [...kb.records,...kb.codes])for(const ref of r.sources)assert.match(kb.sources[ref][1],/^https:\/\//);
});
test('current CAD, exception and legacy forms are distinguished',()=>{
 const find=(id)=>kb.records.find(r=>r.id===id);
 assert.equal(find('cad-c').form,'BSF863');assert.equal(find('cad-other').form,'BSF864');assert.equal(find('exception').status,'Conditional');
 for(const id of ['b3','b2','b232','b13'])assert.equal(find(id).status,'Legacy');
 assert.equal(find('ci1').status,'Conditional');
});
test('filter is case insensitive and includes shared records for each direction',()=>{
 const filter=(input)=>JSON.parse(vm.runInContext('JSON.stringify(filterTradeKnowledge(TRADE_KB.records,'+JSON.stringify(input)+'))',ctx));
 assert.ok(filter({query:'bsf864'}).some(r=>r.id==='cad-other'));
 assert.ok(filter({direction:'Export'}).some(r=>r.id==='invoice'));
 assert.ok(!filter({direction:'Export'}).some(r=>r.id==='cad-c'));
 assert.equal(filter({status:'Legacy'}).length,4);
 assert.equal(filter({query:'unmatched-random-token'}).length,0);
});
test('form-specific field numbering and annexes remain separate',()=>{
 assert.ok(kb.codes.find(r=>r.title.includes('BSF946')).description.includes('4 CAD transaction'));
 assert.ok(kb.codes.find(r=>r.title.includes('Appendix A reference')).description.includes('15 transaction'));
 assert.ok(kb.codes.find(r=>r.title.includes('appendices A–J')).description.includes('J exception BSF946'));
});
test('master register covers each document once with eight stable groups and correctly marked aliases',()=>{
 const rows=JSON.parse(vm.runInContext('JSON.stringify(masterTradeRows(TRADE_KB.records))',ctx));
 assert.equal(rows.length,41);
 assert.deepEqual(new Set(rows.map(r=>r.id)),new Set(kb.records.map(r=>r.id)));
 assert.deepEqual(rows.map(r=>r.number),Array.from({length:41},(_,i)=>i+1));
 assert.deepEqual([...new Set(rows.map(r=>r.group))].map(g=>rows.filter(r=>r.group===g).length),[12,4,4,2,5,7,3,4]);
 assert.ok(rows.find(r=>r.id==='po').alias);
 assert.equal(rows.find(r=>r.id==='po').code,'PO / SO');
 assert.equal(rows.find(r=>r.id==='cad-c').code,'BSF863');
 assert.equal(rows.find(r=>r.id==='cad-c').alias,false);
 assert.equal(rows.find(r=>r.id==='b3').status,'Legacy');
 const markdown=readFileSync(new URL('../docs/MASTER-DOCUMENT-REGISTER.md',import.meta.url),'utf8');
 assert.equal(markdown.split('\n').filter(x=>/^\| \d+ \|/.test(x)).length,41);
});
test('master register filters code aliases, group, status and trade direction without altering order',()=>{
 const filter=(input)=>JSON.parse(vm.runInContext('JSON.stringify(filterMasterTradeRows(masterTradeRows(TRADE_KB.records),'+JSON.stringify(input)+'))',ctx));
 assert.ok(filter({query:'grn'}).some(r=>r.id==='grn'));
 assert.deepEqual(filter({query:'bsf864'}).map(r=>r.id),['cad-other']);
 assert.equal(filter({group:'Customs and import documents'}).length,12);
 assert.equal(filter({status:'Legacy'}).length,4);
 assert.ok(filter({direction:'Export'}).some(r=>r.id==='invoice'));
 assert.ok(!filter({direction:'Export'}).some(r=>r.id==='cad-c'));
 assert.equal(filter({query:'unmatched-random-token'}).length,0);
});

test('original CAD field maps replace copied sample images while preserving both direct official PDF references',()=>{
 const portal=readFileSync(new URL('../portal/knowledge-bank.js',import.meta.url),'utf8');
 const publicGuide=readFileSync(new URL('../marketing/knowledge-pages.mjs',import.meta.url),'utf8');
 const builds=['../marketing/build.mjs','../qa/build-static-preview.mjs','../src/staging-package.ts','../src/portal.ts'].map(f=>readFileSync(new URL(f,import.meta.url),'utf8'));
 for(const source of [portal,publicGuide,...builds]){
  assert.doesNotMatch(source,/cad-official-sample-/);
  for(const name of ['cad-field-map-overview.svg','cad-field-map-lines.svg'])assert.ok(source.includes(name),name);
 }
 for(const name of ['cad-field-map-overview.svg','cad-field-map-lines.svg']){
  const svg=readFileSync(new URL('../portal/'+name,import.meta.url),'utf8');
  assert.match(svg,/FICTIONAL FIELD MAP · NOT AN OFFICIAL FORM/);
  assert.doesNotMatch(svg,/<image\s|<script\s|<script>/);
 }
 assert.ok(publicGuide.includes('#page=47'));
 assert.ok(portal.includes('page]'));
 assert.equal(kb.sources.cadpdf[1].split('#')[1],'page=46');
 assert.equal(kb.records.length,41);
});
