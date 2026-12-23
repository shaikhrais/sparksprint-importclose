// W08 local synthetic landed-cost and evidence review; never posts accounting entries or certifies audits.
import {createHash} from 'node:crypto';
import {SCHEMAS,type Dataset} from '../contract.ts';
import {evaluateProcurement,PROCUREMENT_VERSION,type CanonicalInput,type Coverage,type Finding,type Evidence,type InputRow} from './procurement.ts';
import {evaluateOperations,OPERATIONS_VERSION} from './operations.ts';
import {evaluateCustomsFinance,CUSTOMS_FINANCE_VERSION} from './customs-finance.ts';
export const COST_AUDIT_VERSION='cost-audit-1.0.0';
export const COST_AUDIT_DATASETS=Object.keys(SCHEMAS) as Dataset[];
const v=(r:InputRow,k:string)=>String(r.data[k]);
const n=(r:InputRow,k:string)=>BigInt(Number(r.data[k]));
const sum=(rows:InputRow[],k:string)=>rows.reduce((a,r)=>a+n(r,k),0n);
const key=(...parts:string[])=>JSON.stringify(parts);
function group(rows:InputRow[],fn:(r:InputRow)=>string){const m=new Map<string,InputRow[]>();for(const r of rows){const k=fn(r),a=m.get(k);if(a)a.push(r);else m.set(k,[r])}return m}
function latest(rows:InputRow[],id:string,version:string){const m=new Map<string,InputRow>();for(const r of rows){const k=v(r,id),old=m.get(k);if(!old||n(r,version)>n(old,version))m.set(k,r)}return [...m.values()]}
const evidence=(rows:InputRow[])=>[...new Map(rows.map(r=>[key(r.evidence.dataset,r.evidence.row_key,String(r.evidence.revision)),r.evidence])).values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const evidenceKey=(e:Evidence)=>key(e.dataset,e.row_key,String(e.revision));
const po=(r:InputRow)=>key(v(r,'po_id'),v(r,'po_line_id'));
type CostComponent={component_id:string,category:string,reference:string,currency:string,minor:string,review_status:string,disposition:'included'|'excluded',reason:string,evidence:Evidence[]};
export type LandedCost={
 shipment_id:string,sku:string,uom:string,state:'blocked'|'provisional'|'reviewed_inputs',currency:string|null,
 policy:{policy_id:string,version:string,approved:boolean,basis:string,tax_treatment:string}|null,
 accepted_qty:string|null,total_minor:string|null,unit_cost_minor:string|null,
 components:CostComponent[],blocking_reasons:string[],review_reasons:string[],linked_candidate_issue_ids:string[],evidence:Evidence[]
};
export type AuditCheck={shipment_id:string,kind:string,state:'present_metadata'|'review_required',document_status:string,corroboration_status:string,evidence:Evidence[]};
export function evaluateCostAudit(input:CanonicalInput,tenant:string,asOf:string):{findings:Finding[],coverage:Coverage[],outputs:{landed_costs:LandedCost[],audit_checks:AuditCheck[],layer_summary:{layer:Coverage['layer'],state:Coverage['state'],records:number,candidate_count:number}[],prior_rule_versions:Record<string,string>,prior_candidate_ids:string[],overall_candidate_count:number,notice:string}}{
 const prior=[evaluateProcurement(input,tenant,asOf),evaluateOperations(input,tenant,asOf),evaluateCustomsFinance(input,tenant,asOf)];
 const priorFindings=prior.flatMap(r=>r.findings),findings:Finding[]=[],landed_costs:LandedCost[]=[],audit_checks:AuditCheck[]=[];
 const receipts=group(input.receipts,r=>v(r,'shipment_id')),components=group(input.cost_components,r=>v(r,'shipment_id')),policies=group(latest(input.cost_policies,'policy_id','version'),r=>v(r,'shipment_id'));
 const shipmentsByPo=group(input.shipments,po),invoicesByPo=group(input.invoices,po),freight=group(input.freight,r=>v(r,'shipment_id')),customs=group(latest(input.customs,'cad_id','cad_version'),r=>v(r,'shipment_id')),broker=group(input.broker_lines,r=>v(r,'cad_id'));
 const documents=group(latest(input.documents,'document_id','record_version'),r=>v(r,'shipment_id')),inspections=group(input.inspections,r=>v(r,'shipment_id'));
 for(const sh of [...input.shipments].sort((a,b)=>v(a,'shipment_id').localeCompare(v(b,'shipment_id')))){
  const id=v(sh,'shipment_id'),goods=receipts.get(id)??[],costs=components.get(id)??[],ps=policies.get(id)??[],invs=invoicesByPo.get(po(sh))??[],fr=freight.get(id)??[],cads=customs.get(id)??[],brokerRows=cads.flatMap(c=>broker.get(v(c,'cad_id'))??[]),docs=documents.get(id)??[],ins=inspections.get(id)??[];
  const touched=[sh,...goods,...costs,...ps,...invs,...fr,...cads,...brokerRows],block=new Set<string>(),review=new Set<string>(),listed:CostComponent[]=[];
  const policy=ps.length===1?ps[0]:null,currency=policy?v(policy,'currency'):null,basis=policy?v(policy,'basis'):null,tax=policy?v(policy,'tax_treatment'):null;
  const accepted=goods.length?sum(goods,'accepted_qty'):null;
  if(!policy)block.add(ps.length?'AMBIGUOUS_POLICY':'NO_POLICY');
  if(policy&&policy.data.approved!==true)review.add('POLICY_NOT_APPROVED');
  if(policy&&basis!=='accepted_units')block.add('UNSUPPORTED_ALLOCATION_BASIS');
  if(policy&&tax==='unknown')block.add('UNKNOWN_TAX_TREATMENT');
  if(accepted===null)block.add('RECEIPTS_UNAVAILABLE');else if(accepted===0n)block.add('NO_ACCEPTED_UNITS');
  if((shipmentsByPo.get(po(sh))??[]).length>1)block.add('SPLIT_SHIPMENT_ALLOCATION_UNAVAILABLE');
  if(!costs.length)block.add('NO_COST_COMPONENTS');
  let total=0n;
  const seen=new Set<string>(),matchedSource=new Set<string>(),usedCategories=new Set<string>();
  const expectedSources=[
   ...invs.map(r=>({category:'goods',ref:v(r,'invoice_id'),currency:v(r,'currency'),amount:n(r,'line_minor'),row:r})),
   ...fr.map(r=>({category:'freight',ref:v(r,'freight_id'),currency:v(r,'currency'),amount:n(r,'actual_minor'),row:r})),
   ...cads.flatMap(r=>[{category:'duty',ref:v(r,'cad_id'),currency:v(r,'currency'),amount:n(r,'duty_minor'),row:r},{category:'tax',ref:v(r,'cad_id'),currency:v(r,'currency'),amount:n(r,'tax_minor'),row:r}]),
   ...brokerRows.filter(r=>v(r,'kind')==='service_fee').map(r=>({category:'brokerage',ref:v(r,'fee_ref'),currency:v(r,'currency'),amount:n(r,'amount_minor'),row:r}))
  ];
  for(const r of [...costs].sort((a,b)=>v(a,'component_id').localeCompare(v(b,'component_id')))){
   const category=v(r,'category'),ref=v(r,'reference'),cc=v(r,'currency'),status=v(r,'review_status'),amount=n(r,'minor'),identity=key(category,ref,cc);
   const src=expectedSources.filter(s=>s.category===category&&s.ref===ref&&s.currency===cc);
   const excluded=status==='excluded'||category==='tax'&&tax==='recoverable';
   listed.push({component_id:v(r,'component_id'),category,reference:ref,currency:cc,minor:amount.toString(),review_status:status,disposition:excluded?'excluded':'included',reason:status==='excluded'?'recorded exclusion':category==='tax'&&tax==='recoverable'?'recorded policy excludes recoverable tax (not a tax determination)':'recorded component candidate',evidence:evidence([r,...src.map(s=>s.row)])});
   if(excluded){if(status==='excluded'&&src.some(s=>s.amount>0n)&&!(category==='tax'&&tax==='recoverable'))review.add('RECORDED_SOURCE_COST_EXCLUDED');continue;}
   if(seen.has(identity))block.add('DUPLICATE_COST_REFERENCE');seen.add(identity);usedCategories.add(category);
   if(cc!==currency)block.add('MIXED_OR_UNAPPROVED_CURRENCY');
   else total+=amount;
   if(status!=='approved')review.add('COMPONENT_PENDING_REVIEW');
   if(['goods','freight','duty','tax','brokerage'].includes(category)){
    if(!src.length)review.add('SOURCE_REFERENCE_UNMATCHED');
    else{
     matchedSource.add(identity);
     if(category==='brokerage'&&src.length>1){review.add('AMBIGUOUS_BROKER_FEE');if(!src.some(s=>s.amount===amount))review.add('SOURCE_AMOUNT_DIFFERS');}
     else if(src.reduce((a,s)=>a+s.amount,0n)!==amount)review.add('SOURCE_AMOUNT_DIFFERS');
    }
   }else if(status!=='approved')review.add('UNVERIFIED_MANUAL_COMPONENT');
  }
  if(!usedCategories.has('goods'))block.add('GOODS_COST_UNAVAILABLE');
  if(!invs.length)review.add('GOODS_INVOICE_UNAVAILABLE');
  for(const s of expectedSources){
   if(s.amount===0n||s.category==='tax'&&tax==='recoverable')continue;
   if(!matchedSource.has(key(s.category,s.ref,s.currency))){
    if(s.category==='tax'&&tax==='nonrecoverable')block.add('NONRECOVERABLE_TAX_COMPONENT_MISSING');
    else review.add('SOURCE_COMPONENT_MISSING');
   }
  }
  // With no customs rows a nonrecoverable-tax policy cannot establish a complete tax basis.
  if(tax==='nonrecoverable'&&!cads.length)block.add('TAX_SOURCE_UNAVAILABLE');
  if(!fr.length)review.add('FREIGHT_SOURCE_UNAVAILABLE');
  if(!cads.length)review.add('DECLARATION_SOURCE_UNAVAILABLE');
  const refs=new Set(evidence(touched).map(evidenceKey)),linked=priorFindings.filter(f=>f.evidence.some(e=>refs.has(evidenceKey(e))));
  if(linked.length)review.add('LINKED_RECONCILIATION_CANDIDATES');
  if(prior.some(r=>r.coverage.some(c=>c.state!=='evaluated_available_records')))review.add('UPSTREAM_COVERAGE_INCOMPLETE');
  const state=block.size?'blocked':review.size?'provisional':'reviewed_inputs';
  const unit=state!=='blocked'&&accepted!==null&&accepted>0n?(total*2n+accepted)/(2n*accepted):null;
  landed_costs.push({shipment_id:id,sku:v(sh,'sku'),uom:v(sh,'uom'),state,currency,policy:policy?{policy_id:v(policy,'policy_id'),version:v(policy,'version'),approved:policy.data.approved===true,basis:basis!,tax_treatment:tax!}:null,accepted_qty:accepted?.toString()??null,total_minor:state==='blocked'?null:total.toString(),unit_cost_minor:unit?.toString()??null,components:listed,blocking_reasons:[...block].sort(),review_reasons:[...review].sort(),linked_candidate_issue_ids:linked.map(f=>f.issue_id).sort(),evidence:evidence(touched)});
  const audit=(kind:string,code:string,corroborating:InputRow[],corroboration:string)=>{
   const rows=docs.filter(d=>v(d,'document_kind')===kind),statuses=new Set(rows.map(r=>v(r,'evidence_status'))),document_status=!rows.length?'no_record':statuses.size>1?'mixed':String([...statuses][0]),ok=document_status==='present'&&corroboration==='present';
   const ev=evidence([sh,...rows,...corroborating]);audit_checks.push({shipment_id:id,kind,state:ok?'present_metadata':'review_required',document_status,corroboration_status:corroboration,evidence:ev});
   if(!ok)findings.push({issue_id:createHash('sha256').update(key(tenant,code,'shipment_audit',id)).digest('hex').slice(0,32),rule_code:code,layer:'audit',severity:'review',subject:{type:'shipment_audit',key:id},title:'Audit evidence requires review: '+kind,condition:'Available structured evidence is missing, unknown or conflicting. This is an evidence checklist, not an audit opinion or compliance certification.',action:'Request and verify applicable originals and record authorized review.',observed:{document_kind:kind,document_status,corroboration_status:corroboration},evidence:ev,status:'candidate_review'});
  };
  if(goods.length){const states=new Set(goods.map(r=>v(r,'signed_pod')));audit('signed_pod','AUD-01',goods,states.size>1?'mixed':String([...states][0]));}
  else if(typeof sh.data.actual_arrival==='string'&&sh.data.actual_arrival<=asOf&&n(sh,'shipped_qty')>0n)audit('signed_pod','AUD-01',[],'no_receipt_record');
  if(ins.length)audit('inspection_report','AUD-02',ins,'present');
  if(cads.length){
   const relatedPosts=input.postings.filter(p=>cads.some(c=>v(p,'reference')===v(c,'cad_id')&&v(p,'account_ref')===v(c,'account_ref')&&v(p,'currency')===v(c,'currency')));
   const relatedStatements=input.statements.filter(s=>v(s,'period_end')<=asOf&&relatedPosts.some(p=>v(p,'statement_id')===v(s,'statement_id')&&v(p,'posting_date')>=v(s,'period_start')&&v(p,'posting_date')<=v(s,'period_end')));
   const covered=cads.every(c=>relatedPosts.some(p=>v(p,'reference')===v(c,'cad_id')&&v(p,'account_ref')===v(c,'account_ref')&&v(p,'currency')===v(c,'currency')&&relatedStatements.some(s=>v(s,'statement_id')===v(p,'statement_id')&&v(p,'posting_date')>=v(s,'period_start')&&v(p,'posting_date')<=v(s,'period_end'))));
   audit('statement','AUD-03',[...cads,...relatedPosts,...relatedStatements],covered?'present':'no_linked_completed_statement');
  }
 }
 const coverage:Coverage[]=[
  {layer:'cost',records:landed_costs.length,state:!landed_costs.length?'not_evaluated':landed_costs.some(r=>r.state!=='reviewed_inputs')?'incomplete':'evaluated_available_records',note:'Recorded cost components and policy; accepted-unit basis only, no final inventory posting or tax opinion.'},
  {layer:'audit',records:audit_checks.length,state:!audit_checks.length?'not_evaluated':audit_checks.some(c=>c.state!=='present_metadata')?'incomplete':'evaluated_available_records',note:'Structured POD, inspection report and statement evidence checklist; upstream candidates summarized separately. No original-document inspection or audit opinion.'}
 ];
 findings.sort((a,b)=>a.rule_code.localeCompare(b.rule_code)||a.subject.key.localeCompare(b.subject.key));
 const all=[...priorFindings,...findings],layer_summary=[...prior.flatMap(r=>r.coverage),...coverage].map(c=>({layer:c.layer,state:c.state,records:c.records,candidate_count:all.filter(f=>f.layer===c.layer).length}));
 return {findings,coverage,outputs:{landed_costs,audit_checks,layer_summary,prior_rule_versions:{procurement:PROCUREMENT_VERSION,operations:OPERATIONS_VERSION,customs_finance:CUSTOMS_FINANCE_VERSION},prior_candidate_ids:priorFindings.map(f=>f.issue_id).sort(),overall_candidate_count:all.length,notice:'Current synthetic normalized records only. Reviewed inputs are not final costs, compliance or a confirmed recovery.'}};
}
