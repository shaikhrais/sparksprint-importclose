// Fail closed: a planning/QA guard, not a deployment utility.
import {readFileSync} from 'node:fs';
const record=JSON.parse(readFileSync(new URL('./production-gates.json',import.meta.url),'utf8'));
const required=['browser-accessibility','identity-and-access','hosting-and-secrets','privacy-and-contract','source-formats','production-security-recovery','customer-pilot','external-integrations'];
const gates=Array.isArray(record.gates)?record.gates:[];
const allPresent=required.every(id=>gates.filter(g=>g.id===id).length===1);
const blocked=gates.filter(g=>g.status!=='verified'||typeof g.evidence!=='string'||!g.evidence.trim());
console.log(JSON.stringify({status:allPresent&&!blocked.length?'GATE_RECORD_VERIFIED':'PRODUCTION_BLOCKED',required,blocked,notice:'Gate record only; separate owner deployment approval required.'},null,2));
if(!allPresent||blocked.length)process.exitCode=2;
