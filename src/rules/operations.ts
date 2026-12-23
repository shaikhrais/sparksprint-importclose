// W06 synthetic operations checks. Never infer physical defects, charges or legal liability.
import {createHash} from 'node:crypto';
import type {CanonicalInput,Coverage,Finding,InputRow} from './procurement.ts';
export const OPERATIONS_VERSION='operations-1.0.0';
export const OPERATIONS_DATASETS=['purchase_orders','shipments','inspections','freight','receipts'] as const;
const val=(r:InputRow,k:string)=>String(r.data[k]);
const n=(r:InputRow,k:string)=>BigInt(Number(r.data[k]));
const sum=(rows:InputRow[],k:string)=>rows.reduce((a,r)=>a+n(r,k),0n);
const key=(po:string,line:string)=>JSON.stringify([po,line]);
function byShipment(rows:InputRow[]){
 const m=new Map<string,InputRow[]>();
 for(const r of rows){const id=val(r,'shipment_id');const a=m.get(id);if(a)a.push(r);else m.set(id,[r])}return m;
}
// Decimal thresholds are proportions, not percentage points. Compare ratios with exact integer arithmetic.
function threshold(value:string):{numerator:bigint,denominator:bigint}|null{
 const [whole,fraction='']=value.split('.');
 if(whole!=='0'&&whole!=='1')return null;
 const denominator=10n**BigInt(fraction.length),numerator=BigInt(whole)*denominator+BigInt(fraction||'0');
 return numerator<=denominator?{numerator,denominator}:null;
}
export function evaluateOperations(input:CanonicalInput,tenant:string,asOf:string):{findings:Finding[],coverage:Coverage[]} {
 const findings:Finding[]=[];
 const add=(rule_code:string,layer:Finding['layer'],severity:Finding['severity'],type:string,id:string,title:string,condition:string,action:string,observed:Record<string,string>,rows:InputRow[],nominal?:Finding['nominal'])=>{
  const evidence=[...new Map(rows.map(r=>[JSON.stringify([r.evidence.dataset,r.evidence.row_key,r.evidence.revision]),r.evidence])).values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  findings.push({issue_id:createHash('sha256').update(JSON.stringify([tenant,rule_code,type,id])).digest('hex').slice(0,32),rule_code,layer,severity,subject:{type,key:id},title,condition,action,observed,evidence,status:'candidate_review',...(nominal?{nominal}:{})});
 };
 const ins=byShipment(input.inspections),freight=byShipment(input.freight),receipts=byShipment(input.receipts);
 const orders=new Map(input.purchase_orders.map(o=>[key(val(o,'po_id'),val(o,'line_id')),o]));
 let qualityIncomplete=false,logisticsIncomplete=false,warehouseIncomplete=false;
 for(const sh of input.shipments){
  const id=val(sh,'shipment_id'),shipped=n(sh,'shipped_qty'),packed=n(sh,'packed_qty'),eta=val(sh,'eta'),arrival=sh.data.actual_arrival;
  const checks=ins.get(id)??[],charges=freight.get(id)??[],goods=receipts.get(id)??[];
  const o=orders.get(key(val(sh,'po_id'),val(sh,'po_line_id')));
  const received=sum(goods,'received_qty'),damaged=sum(goods,'damaged_qty'),accepted=sum(goods,'accepted_qty');
  const disposition={shipped_qty:shipped.toString(),received_qty:goods.length?received.toString():'unknown',damaged_qty:goods.length?damaged.toString():'unknown',accepted_qty:goods.length?accepted.toString():'unknown',uom:val(sh,'uom')};
  const arrived=typeof arrival==='string'&&arrival<=asOf;
  if(damaged>0n){
   add('QC-01','quality','high','shipment',id,'Recorded warehouse damage','Available receipt records report damaged units. Distinct receipt IDs are assumed to represent disjoint quantities; the records do not prove damage or supplier liability.','Verify physical count, photos, receiving evidence and claim eligibility.',disposition,[sh,...goods,...(o?[o]:[])],o?{minor_units:(damaged*n(o,'unit_minor')).toString(),currency:val(o,'currency'),basis:'Recorded damaged units × PO unit price; not a confirmed recovery.'}:undefined);
  }
  if(shipped>0n&&!checks.length){qualityIncomplete=true;add('QC-03','quality','review','shipment',id,'Inspection evidence unavailable','No linked normalized inspection record. Inspection applicability and timing are unverified.','Confirm inspection requirements and request report if applicable.',{inspection_records:'0'},[sh]);}
  for(const r of checks){
   const sample=n(r,'sample_qty'),defect=n(r,'defect_qty'),result=val(r,'result'),t=threshold(val(r,'threshold'));
   const obs={sample_qty:sample.toString(),defect_qty:defect.toString(),threshold_proportion:val(r,'threshold'),reported_result:result};
   if(sample===0n||!t||result==='pending'||result==='unknown'){
    qualityIncomplete=true;add('QC-03','quality','review','inspection',val(r,'inspection_id'),'Inspection evidence incomplete','No usable positive sample, threshold outside 0–1, or result not finalized. No defect-rate conclusion is made.','Confirm the approved inspection policy and obtain a completed report.',obs,[sh,r]);continue;
   }
   const exceeds=defect*t.denominator>sample*t.numerator;
   if(result==='fail'||exceeds){
    if(result==='pass'&&exceeds)qualityIncomplete=true;
    add('QC-02','quality','high','inspection',val(r,'inspection_id'),'Inspection result or sampled defect ratio requires review','Reported failure or recorded sampled defect ratio exceeds the declared threshold; sample findings are not extrapolated to all goods.','Confirm inspection method, threshold, report and disposition with qualified staff.',{...obs,exceeds_threshold:String(exceeds)},[sh,r]);
   }
  }
  if(packed!==shipped){
   add('FRT-02','logistics','review','shipment',id,'Packed and shipped quantities differ','Recorded packing and dispatch totals differ; partial loading or source timing may explain this.','Verify packing and dispatch records.',{packed_qty:packed.toString(),shipped_qty:shipped.toString(),uom:val(sh,'uom')},[sh]);
  }
  if(shipped>0n&&!arrived&&eta<asOf){
   logisticsIncomplete=true;add('LOG-01','logistics','review','shipment',id,'Estimated arrival passed without confirmed arrival','The recorded ETA is before the selected date and no actual arrival on or before that date is recorded. ETA is not an agreed delivery guarantee.','Ask carrier for current status; verify ETA and arrival evidence.',{eta,actual_arrival:arrival===null?'unknown':String(arrival),as_of:asOf},[sh]);
  }
  if(shipped>0n&&!charges.length){
   logisticsIncomplete=true;add('FRT-03','logistics','review','shipment',id,'Freight cost evidence unavailable','No normalized linked freight record; charge may be pending or not applicable.','Confirm freight terms and obtain available quote and invoice records.',{freight_records:'0'},[sh]);
  }
  for(const r of charges){
   const quote=n(r,'quote_minor'),actual=n(r,'actual_minor'),approval=val(r,'extra_approval'),currency=val(r,'currency');
   if(actual>quote&&approval!=='approved'){
    if(approval==='unknown'||approval==='not_applicable')logisticsIncomplete=true;
    add('FRT-01','logistics','high','freight',val(r,'freight_id'),'Freight charge exceeds quote without recorded approval','Same-record actual freight cost exceeds its quote without an approved extra. Source charge scope and approval may be incomplete.','Check the carrier invoice, quote, surcharge terms and authorization.',{quote_minor:quote.toString(),actual_minor:actual.toString(),difference_minor:(actual-quote).toString(),extra_approval:approval,currency},[sh,r],{minor_units:(actual-quote).toString(),currency,basis:'Recorded actual freight minus recorded quote, not a confirmed credit.'});
   }
  }
  if(!goods.length&&shipped>0n){
   warehouseIncomplete=true;
   if(arrived)add('WH-03','warehouse','review','shipment',id,'Receiving record unavailable after recorded arrival','No linked receipt record; received quantity is unknown, not zero.','Request goods receipt and confirm receiving completion.',{...disposition,actual_arrival:String(arrival)},[sh]);
  }else if(goods.length&&received<shipped){
   warehouseIncomplete=true;
   add('WH-01','warehouse','high','shipment',id,'Recorded received quantity below shipped quantity','Distinct receipt records total below recorded shipped quantity; partial receipts, timing, duplicates or missing records may explain the difference.','Verify complete receipts, transfer timing and actual counts before opening a claim.',{...disposition,short_qty:(shipped-received).toString(),arrival_confirmed:String(arrived)},[sh,...goods]);
  }else if(goods.length&&received>shipped){
   warehouseIncomplete=true;add('WH-02','warehouse','review','shipment',id,'Recorded received quantity exceeds shipped quantity','Available receiving totals exceed the recorded shipped quantity.','Check duplicate receiving entries, units and shipment association.',{...disposition,excess_qty:(received-shipped).toString()},[sh,...goods]);
  }
 }
 // A zero-quantity shipment can still contain evidence worth reviewing.
 const relevant=input.shipments.filter(s=>n(s,'shipped_qty')>0n||n(s,'packed_qty')>0n||(ins.get(val(s,'shipment_id'))?.length??0)>0||(freight.get(val(s,'shipment_id'))?.length??0)>0||(receipts.get(val(s,'shipment_id'))?.length??0)>0).length;
 const coverage:Coverage[]=[
  {layer:'quality',records:relevant,state:!relevant?'not_evaluated':qualityIncomplete?'incomplete':'evaluated_available_records',note:'Recorded inspections and warehouse damage only. Sample ratios are not total defect rates. Physical quality, applicability and claim liability require human verification.'},
  {layer:'logistics',records:relevant,state:!relevant?'not_evaluated':logisticsIncomplete?'incomplete':'evaluated_available_records',note:'Recorded packing, dispatch, outstanding ETA and quote/actual charges. Arrival after ETA alone does not establish a penalty.'},
  {layer:'warehouse',records:relevant,state:!relevant?'not_evaluated':warehouseIncomplete?'incomplete':'evaluated_available_records',note:'Receipt totals assume disjoint receipt IDs; no completeness flag or receipt timestamps exist. As-of applies to ETA and arrival, not a historical receipt cutoff. Missing receipt is unknown, never zero.'}
 ];
 findings.sort((a,b)=>a.rule_code.localeCompare(b.rule_code)||a.subject.key.localeCompare(b.subject.key));
 return {findings,coverage};
}
