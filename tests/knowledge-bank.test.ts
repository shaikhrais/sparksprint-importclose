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
