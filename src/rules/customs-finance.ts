// W07: deterministic synthetic record reconciliation, not customs advice or accounting instructions.
import {createHash} from 'node:crypto';
import type {CanonicalInput,Coverage,Finding,InputRow} from './procurement.ts';
export const CUSTOMS_FINANCE_VERSION='customs-finance-1.0.0';
export const CUSTOMS_FINANCE_DATASETS=['shipments','customs','documents','statements','postings','broker_lines','ledger','payments'] as const;
const v=(r:InputRow,k:string)=>String(r.data[k]);
const n=(r:InputRow,k:string)=>BigInt(Number(r.data[k]));
const sum=(rows:InputRow[],k:string)=>rows.reduce((a,r)=>a+n(r,k),0n);
const key=(...args:string[])=>JSON.stringify(args);
const group=(rows:InputRow[],fn:(r:InputRow)=>string)=>{const m=new Map<string,InputRow[]>();for(const r of rows){const k=fn(r),a=m.get(k);if(a)a.push(r);else m.set(k,[r])}return m};
const latest=(rows:InputRow[],id:string,version:string)=>{const m=new Map<string,InputRow>();for(const r of rows){const k=v(r,id),old=m.get(k);if(!old||n(r,version)>n(old,version))m.set(k,r)}return [...m.values()]};
const account=(r:InputRow)=>key(v(r,'account_ref'),v(r,'currency'));
const inPeriod=(date:string,s:InputRow)=>date>=v(s,'period_start')&&date<=v(s,'period_end');
const statuses=(docs:InputRow[],kind:string)=>{const rows=docs.filter(r=>v(r,'document_kind')===kind),values=new Set(rows.map(r=>v(r,'evidence_status')));return {rows,status:!rows.length?'no_record':values.size>1?'mixed':String([...values][0])}};
export function evaluateCustomsFinance(input:CanonicalInput,tenant:string,asOf:string):{findings:Finding[],coverage:Coverage[]}{
 const findings:Finding[]=[];
 const add=(rule_code:string,layer:'customs'|'finance',severity:Finding['severity'],type:string,id:string,title:string,condition:string,action:string,observed:Record<string,string>,rows:InputRow[],nominal?:Finding['nominal'])=>{
  const evidence=[...new Map(rows.map(r=>[key(r.evidence.dataset,r.evidence.row_key,String(r.evidence.revision)),r.evidence])).values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  findings.push({issue_id:createHash('sha256').update(key(tenant,rule_code,type,id)).digest('hex').slice(0,32),rule_code,layer,severity,subject:{type,key:id},title,condition,action,observed,evidence,status:'candidate_review',...(nominal?{nominal}:{})});
 };
 const declarations=latest(input.customs,'cad_id','cad_version'),documents=latest(input.documents,'document_id','record_version');
 const cadByShipment=group(declarations,r=>v(r,'shipment_id')),docsByShipment=group(documents,r=>v(r,'shipment_id')),brokerByCad=group(input.broker_lines,r=>v(r,'cad_id'));
 const statements=input.statements.filter(r=>v(r,'period_end')<=asOf),statementsByAccount=group(statements,account),postByStatement=group(input.postings,r=>v(r,'statement_id')),ledgerByAccount=group(input.ledger,r=>key(account(r),v(r,'period_end'))),payments=input.payments.filter(r=>v(r,'date')<=asOf),paymentsByAccount=group(payments,account);
 let customsIncomplete=false,financeIncomplete=false;
 for(const sh of input.shipments){
  const shipment=v(sh,'shipment_id'),cads=cadByShipment.get(shipment)??[],docs=docsByShipment.get(shipment)??[];
  if(!cads.length&&n(sh,'shipped_qty')>0n){customsIncomplete=true;if(typeof sh.data.actual_arrival==='string'&&sh.data.actual_arrival<=asOf)add('CUS-02','customs','review','shipment',shipment,'Declaration record unavailable','Recorded arrival has no linked normalized declaration; applicability and filing timing are not established.','Ask the importer or licensed broker for applicable records.',{declaration_records:'0'},[sh]);}
  if(cads.length>1){
   customsIncomplete=true;add('CUS-03','customs','review','shipment',shipment,'Multiple declarations require scope review','Several latest declaration IDs reference one shipment; line allocation, UOM and split declarations are not established.','Review declaration scope before comparing quantities.',{declaration_records:String(cads.length),shipped_qty:n(sh,'shipped_qty').toString()},[sh,...cads]);
  }else if(cads.length===1&&n(cads[0],'declared_qty')!==n(sh,'shipped_qty')){
   customsIncomplete=true;add('CUS-03','customs','review','shipment',shipment,'Declared and shipped quantities differ','Single linked declaration quantity differs from recorded shipment quantity. Declaration unit and scope are not independently verified.','Verify equivalent units, declaration lines and amendments with the broker.',{declared_qty:n(cads[0],'declared_qty').toString(),shipped_qty:n(sh,'shipped_qty').toString(),shipment_uom:v(sh,'uom')},[sh,...cads]);
  }
  for(const cad of cads){
   const id=v(cad,'cad_id'),origin=statuses(docs,'origin_evidence'),cadDoc=statuses(docs,'cad');
   if(v(cad,'origin_evidence')!=='present'||origin.status!=='present'){
    customsIncomplete=true;add('CUS-01','customs','review','declaration',id,'Origin evidence requires review','The latest declaration or corroborating structured document metadata does not establish origin evidence. No preference entitlement or legal deficiency is determined.','Ask the importer or licensed broker to verify applicable original evidence.',{declared_origin:v(cad,'origin_country'),declaration_origin_status:v(cad,'origin_evidence'),document_status:origin.status,cad_version:v(cad,'cad_version')},[sh,cad,...origin.rows]);
   }
   if(cadDoc.status!=='present'){customsIncomplete=true;add('CUS-04','customs','review','declaration',id,'Declaration document evidence unavailable','Linked structured declaration document metadata is missing, unknown or conflicting.','Verify the actual declaration and amendment version with authorized staff.',{document_status:cadDoc.status,cad_version:v(cad,'cad_version')},[sh,cad,...cadDoc.rows]);}
  }
 }
 // Match broker records only to latest declared ID and currency. Fees may be legitimately split or repeated.
 for(const cad of declarations){
  const id=v(cad,'cad_id'),currency=v(cad,'currency'),all=brokerByCad.get(id)??[],matched=all.filter(r=>v(r,'currency')===currency),mismatched=all.filter(r=>v(r,'currency')!==currency);
  if(mismatched.length){financeIncomplete=true;add('FIN-06','finance','review','declaration_currency',id,'Broker records use a different currency','Broker currency does not match the latest declaration currency. No conversion or implied FX is applied.','Verify amendments, scope and agreed currency evidence.',{declaration_currency:currency,other_currencies:[...new Set(mismatched.map(r=>v(r,'currency')))].sort().join(',')},[cad,...mismatched]);}
  for(const [kind,field] of [['duty_pass_through','duty_minor'],['tax_pass_through','tax_minor']] as const){
   const rows=matched.filter(r=>v(r,'kind')===kind),expected=n(cad,field),observed=sum(rows,'amount_minor');
   if((!rows.length&&expected>0n)||(rows.length&&observed!==expected)){
    financeIncomplete=true;add('FIN-06','finance','review','declaration_pass_through',key(id,kind),'Broker pass-through requires review','Available same-currency pass-through records are absent or differ from the latest declaration amount. Direct payment, partial invoicing or timing may explain this.','Confirm the applicable broker invoice and account payment arrangement.',{kind,declared_minor:expected.toString(),recorded_minor:rows.length?observed.toString():'unknown',currency},[cad,...rows]);
   }
  }
  for(const [ref,rows] of group(matched,r=>v(r,'fee_ref'))){
   if(rows.length<2||!rows.some(r=>v(r,'kind')==='service_fee'))continue;
   const identical=rows.every(r=>v(r,'kind')==='service_fee'&&n(r,'amount_minor')===n(rows[0],'amount_minor'));
   if(!identical)financeIncomplete=true;
   const amount=identical?n(rows[0],'amount_minor')*BigInt(rows.length-1):undefined;
   add('FIN-02','finance','review','broker_fee',key(id,currency,ref),'Repeated broker fee reference','Two or more records share a fee reference within the same declaration and currency. Repeated references may be valid installments; mixed kinds or amounts are ambiguous.','Verify original invoice lines, service period and fee terms before requesting correction.',{fee_ref:ref,records:String(rows.length),currency,identical_service_amounts:String(identical)},[cad,...rows],amount!==undefined?{minor_units:amount.toString(),currency,basis:'Identical service fee amount × repetitions beyond one; candidate only, not confirmed credit.'}:undefined);
  }
 }
 // Finished statement periods only. Do not aggregate overlapping periods into a single balance.
 const ambiguous=new Set<string>();
 for(const [scope,rows] of statementsByAccount){
  const sorted=[...rows].sort((a,b)=>v(a,'period_start').localeCompare(v(b,'period_start'))||v(a,'period_end').localeCompare(v(b,'period_end')));
  let cluster:InputRow[]=[],end='';
  const flush=()=>{if(cluster.length>1){financeIncomplete=true;for(const s of cluster)ambiguous.add(v(s,'statement_id'));add('FIN-09','finance','review','statement_overlap',key(scope,...cluster.map(s=>v(s,'statement_id')).sort()),'Overlapping statement periods','Available statement periods overlap in the same account and currency. Cross-statement comparisons are withheld for these periods.','Confirm authoritative period versions and account scope.',{statement_ids:cluster.map(r=>v(r,'statement_id')).sort().join(',')},cluster)}};
  for(const s of sorted){if(cluster.length&&v(s,'period_start')>end){flush();cluster=[];end=''}cluster.push(s);if(v(s,'period_end')>end)end=v(s,'period_end')}flush();
 }
 const eligiblePostings:InputRow[]=[];
 for(const s of statements){
  const id=v(s,'statement_id'),rows=postByStatement.get(id)??[],inRows=rows.filter(r=>inPeriod(v(r,'posting_date'),s)),outside=rows.filter(r=>!inPeriod(v(r,'posting_date'),s)),currency=v(s,'currency');
  if(outside.length){financeIncomplete=true;add('FIN-08','finance','review','statement',id,'Posting dates outside statement period','Linked postings fall outside the statement period. Only in-period rows enter the arithmetic comparison.','Verify period assignment and original transaction dates.',{outside_count:String(outside.length),period_start:v(s,'period_start'),period_end:v(s,'period_end')},[s,...outside]);}
  const opening=n(s,'opening_minor'),computed=opening+sum(inRows,'signed_minor'),stated=n(s,'closing_minor');
  if(computed!==stated){financeIncomplete=true;add('FIN-03','finance','review','statement',id,'Statement arithmetic does not reconcile','Opening balance plus available in-period signed postings differs from the recorded closing balance. Missing or duplicate transactions may explain this.','Compare the complete original statement and posting export.',{opening_minor:opening.toString(),computed_closing_minor:computed.toString(),stated_closing_minor:stated.toString(),currency},[s,...inRows]);}
  if(ambiguous.has(id))continue;
  eligiblePostings.push(...inRows);
  const ledgers=ledgerByAccount.get(key(account(s),v(s,'period_end')))??[];
  if(ledgers.length!==1){financeIncomplete=true;add('FIN-04','finance','review','statement',id,'Ledger balance evidence unavailable or ambiguous','No unique ledger balance exists for the exact account, currency and period end.','Provide the correct ledger account balance and period mapping.',{ledger_records:String(ledgers.length),currency,period_end:v(s,'period_end')},[s,...ledgers]);}
  else if(n(ledgers[0],'closing_minor')!==stated){
   financeIncomplete=true;add('FIN-01','finance','high','statement',id,'Statement and ledger closing balances differ','Recorded statement and matched ledger closing balances differ. A difference is not a refund or automatic adjustment.','Review timing, account mapping, credits and unapplied entries with authorized finance staff.',{computed_closing_minor:computed.toString(),statement_closing_minor:stated.toString(),ledger_closing_minor:n(ledgers[0],'closing_minor').toString(),signed_difference_minor:(stated-n(ledgers[0],'closing_minor')).toString(),currency,statement_arithmetic_matches:String(computed===stated)},[s,...inRows,...ledgers]);
  }
  // Same account, currency, reference and completed statement period; no date-only or amount-only match.
  const bankRows=(paymentsByAccount.get(account(s))??[]).filter(r=>inPeriod(v(r,'date'),s));
  const postPayments=group(inRows.filter(r=>v(r,'kind')==='payment'),r=>v(r,'reference')),bankByRef=group(bankRows,r=>v(r,'reference'));
  for(const ref of new Set([...postPayments.keys(),...bankByRef.keys()])){
   const p=postPayments.get(ref)??[],b=bankByRef.get(ref)??[],posted=-sum(p,'signed_minor'),bank=sum(b,'amount_minor');
   if(!p.length||!b.length||posted!==bank){financeIncomplete=true;add('FIN-05','finance','review','statement_payment',key(id,ref),'Payment reference needs reconciliation','Available payment postings and recorded bank payments do not match exactly by account, currency, reference and completed period. Missing evidence is unknown; timing can explain differences.','Confirm payment receipt, posting dates, reference and bank evidence.',{reference:ref,posted_minor:p.length?posted.toString():'unknown',bank_minor:b.length?bank.toString():'unknown',currency},[s,...p,...b]);}
  }
 }
 // Bank and ledger records without an eligible matching statement are coverage gaps.
 for(const b of payments){const scope=statementsByAccount.get(account(b))??[];if(!scope.some(s=>inPeriod(v(b,'date'),s))){financeIncomplete=true;add('FIN-10','finance','review','payment',v(b,'payment_id'),'Payment outside available completed statements','No matching completed statement period exists for the recorded payment account and currency.','Request the applicable statement when available.',{reference:v(b,'reference'),currency:v(b,'currency'),payment_date:v(b,'date')},[b]);}}
 for(const l of input.ledger.filter(r=>v(r,'period_end')<=asOf)){const scope=statementsByAccount.get(account(l))??[];if(!scope.some(s=>v(s,'period_end')===v(l,'period_end'))){financeIncomplete=true;add('FIN-10','finance','review','ledger',v(l,'ledger_id'),'Ledger balance outside available completed statements','No matching statement for the ledger account, currency and period end.','Confirm account scope and obtain the relevant statement.',{period_end:v(l,'period_end'),currency:v(l,'currency')},[l]);}}
 // Charge references are evaluated only against eligible rows with matching CAD ID/account/currency.
 const chargeGroups=group(eligiblePostings.filter(r=>v(r,'kind')==='charge'),r=>key(account(r),v(r,'reference')));
 for(const cad of declarations){
  const expected=n(cad,'duty_minor')+n(cad,'tax_minor'),rows=chargeGroups.get(key(account(cad),v(cad,'cad_id')))??[],observed=sum(rows,'signed_minor');
  if((!rows.length&&expected>0n)||(rows.length&&observed!==expected)){financeIncomplete=true;const linked=statements.filter(s=>rows.some(r=>v(r,'statement_id')===v(s,'statement_id')));add('FIN-07','finance','review','declaration',v(cad,'cad_id'),'Declaration charge posting needs review','Available same-account, same-currency charge references differ from the latest declaration duty plus tax or are absent. No assumption about posting dates, amendment credits, liability or payment route.','Verify exact declaration charge references and adjustment history with authorized finance staff.',{declared_duty_tax_minor:expected.toString(),posted_charge_minor:rows.length?observed.toString():'unknown',currency:v(cad,'currency')},[cad,...rows,...linked]);}
 }
 const cRecords=input.shipments.length+declarations.length;
 const fRecords=declarations.length+statements.length+payments.length+input.ledger.filter(r=>v(r,'period_end')<=asOf).length+input.broker_lines.length;
 const coverage:Coverage[]=[
  {layer:'customs',records:cRecords,state:!cRecords?'not_evaluated':customsIncomplete?'incomplete':'evaluated_available_records',note:'Latest normalized declaration and origin/document metadata; no original file review, tariff, origin or legal determination.'},
  {layer:'finance',records:fRecords,state:!fRecords?'not_evaluated':financeIncomplete?'incomplete':'evaluated_available_records',note:'Completed statement periods and available current declaration/broker records only. No FX, automatic payments, accounting adjustments or recovery determination. As-of is not historical reconstruction.'}
 ];
 findings.sort((a,b)=>a.rule_code.localeCompare(b.rule_code)||a.subject.key.localeCompare(b.subject.key));
 return {findings,coverage};
}
