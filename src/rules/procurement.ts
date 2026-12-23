// Deterministic local W05 rules. No regulatory determinations, recovery promises or external writes.
import {createHash} from 'node:crypto';
import type {Dataset,Row} from '../contract.ts';
export const PROCUREMENT_VERSION='procurement-1.0.0';
export const PROCUREMENT_DATASETS=['suppliers','purchase_orders','invoices','shipments','documents'] as const;
export type ProcurementDataset=typeof PROCUREMENT_DATASETS[number];
export type Evidence={dataset:Dataset,row_key:string,revision:number,source_id:string,source_row:number,source_sha256:string};
export type InputRow={data:Row,evidence:Evidence};
export type CanonicalInput=Record<Dataset,InputRow[]>;
export type Finding={
 issue_id:string,rule_code:string,layer:'suppliers'|'purchase'|'documents',severity:'review'|'high',
 subject:{type:string,key:string},title:string,condition:string,action:string,
 observed:Record<string,string>,
 nominal?:{minor_units:string,currency:string,basis:string},
 evidence:Evidence[],status:'candidate_review'
};
export type Coverage={layer:'suppliers'|'purchase'|'documents',records:number,state:'evaluated_available_records'|'not_evaluated'|'incomplete',note:string};
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const val=(r:InputRow,k:string)=>String(r.data[k]);
const n=(r:InputRow,k:string)=>BigInt(Number(r.data[k]));
const sum=(rows:InputRow[],k:string)=>rows.reduce((a,r)=>a+n(r,k),0n);
const poKey=(po:string,line:string)=>JSON.stringify([po,line]);
const evidence=(rows:InputRow[])=>[...new Map(rows.map(r=>[JSON.stringify([r.evidence.dataset,r.evidence.row_key,r.evidence.revision]),r.evidence])).values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
export function evaluateProcurement(input:CanonicalInput,tenant:string,asOf:string):{findings:Finding[],coverage:Coverage[]} {
 const findings:Finding[]=[];
 const add=(rule_code:string,layer:Finding['layer'],severity:Finding['severity'],type:string,key:string,title:string,condition:string,action:string,observed:Record<string,string>,rows:InputRow[],nominal?:Finding['nominal'])=>{
  findings.push({issue_id:hash(JSON.stringify([tenant,rule_code,type,key])).slice(0,32),rule_code,layer,severity,subject:{type,key},title,condition,action,observed,...(nominal?{nominal}:{}),evidence:evidence(rows),status:'candidate_review'});
 };
 const suppliers=input.suppliers,orders=input.purchase_orders,invoices=input.invoices,shipments=input.shipments;
 // Latest declared version per document ID: canonical storage revisions are already reduced by caller.
 const byDocument=new Map<string,InputRow>();
 for(const d of input.documents){const id=val(d,'document_id'),old=byDocument.get(id);if(!old||n(d,'record_version')>n(old,'record_version'))byDocument.set(id,d)}
 const documents=[...byDocument.values()];
 const poBySupplier=new Map<string,InputRow[]>(),invoiceByPO=new Map<string,InputRow[]>(),shipmentByPO=new Map<string,InputRow[]>(),docsByShipment=new Map<string,InputRow[]>();
 const put=(m:Map<string,InputRow[]>,k:string,r:InputRow)=>{const a=m.get(k);if(a)a.push(r);else m.set(k,[r])};
 for(const o of orders)put(poBySupplier,val(o,'supplier_id'),o);
 for(const i of invoices)put(invoiceByPO,poKey(val(i,'po_id'),val(i,'po_line_id')),i);
 for(const s of shipments)put(shipmentByPO,poKey(val(s,'po_id'),val(s,'po_line_id')),s);
 for(const d of documents)put(docsByShipment,val(d,'shipment_id'),d);
 let supplierIncomplete=false,poIncomplete=false,docIncomplete=false;
 for(const s of suppliers){
  const supplier=val(s,'supplier_id'),status=val(s,'certificate_status'),expiry=s.data.certificate_expiry;
  const pos=poBySupplier.get(supplier)??[],linked=pos.flatMap(o=>shipmentByPO.get(poKey(val(o,'po_id'),val(o,'line_id')))??[]);
  const certs=linked.flatMap(sh=>(docsByShipment.get(val(sh,'shipment_id'))??[]).filter(d=>val(d,'document_kind')==='supplier_certificate'));
  if(status!=='present'||typeof expiry!=='string'||expiry<asOf){
   supplierIncomplete=true;
   add('SUP-01','suppliers','review','supplier',supplier,'Supplier certificate requires review','The supplied certificate tracking record is missing, unknown or expired as of the selected date. This is a fixture evidence check, not a legal certificate requirement.','Ask procurement to verify applicable documentation and current validity.',{certificate_status:status,certificate_expiry:expiry===null?'unknown':String(expiry),as_of:asOf},[s,...pos,...linked,...certs]);
  }else if(linked.length&&linked.some(sh=>{const ds=(docsByShipment.get(val(sh,'shipment_id'))??[]).filter(d=>val(d,'document_kind')==='supplier_certificate');return !ds.length||ds.some(d=>val(d,'evidence_status')!=='present')})){
   supplierIncomplete=true;
   add('SUP-02','suppliers','review','supplier',supplier,'Supplier certificate evidence not fully corroborated','Supplier tracking says present, but linked shipment metadata lacks complete corroborating certificate evidence.','Verify the actual document and applicable customer requirements.',{supplier_status:status,document_records:String(certs.length)},[s,...pos,...linked,...certs]);
  }
 }
 for(const o of orders){
  const key=poKey(val(o,'po_id'),val(o,'line_id')),inv=invoiceByPO.get(key)??[],sh=shipmentByPO.get(key)??[],ordered=n(o,'ordered_qty'),billed=sum(inv,'invoiced_qty'),shipped=sum(sh,'shipped_qty');
  const orderedUnit=n(o,'unit_minor'),currency=val(o,'currency'),sameCurrency=inv.every(i=>val(i,'currency')===currency);
  const src=[o,...inv,...sh],obs={ordered_qty:ordered.toString(),invoiced_qty:billed.toString(),shipped_qty:sh.length?shipped.toString():'unknown',uom:val(o,'uom')};
  if(!sh.length&&inv.length){
   poIncomplete=true;add('PO-05','purchase','review','po_line',key,'Shipment evidence unavailable','Invoice quantity cannot be compared with shipment quantity because there are no linked shipment records.','Request shipment and packing evidence; do not assume zero shipped.',obs,src);
  }
  if(sh.length&&!inv.length&&shipped>0n){
   poIncomplete=true;add('PO-06','purchase','review','po_line',key,'Commercial invoice evidence unavailable','Shipment records contain a positive quantity but no linked normalized invoice line. Invoice may not yet be issued or imported.','Request invoice records or confirm timing.',{...obs,invoiced_qty:'unknown'},src);
  }
  if(!sh.length&&!inv.length)poIncomplete=true;
  if(sh.length&&inv.length&&billed>shipped){
   const delta=billed-shipped;
   add('PO-01','purchase','high','po_line',key,'Invoice quantity exceeds recorded shipped quantity','Aggregate invoice quantity is greater than aggregate shipped quantity for the linked PO line. Source coverage and timing must be verified before treating this as overbilling.','Check partial shipments, invoice scope, backorders and vendor clarification.',{...obs,excess_qty:delta.toString()},src,sameCurrency?{minor_units:(delta*orderedUnit).toString(),currency,basis:'Nominal excess quantity × PO unit price; not a confirmed recovery.'}:undefined);
  }
  if(inv.length&&billed>ordered){
   add('PO-02','purchase','high','po_line',key,'Invoice quantity exceeds ordered quantity','Available invoice lines total more units than the recorded purchase order. May overlap with PO-01; amounts must not be summed.','Check approved order amendments and invoice scope.',{...obs,excess_qty:(billed-ordered).toString()},src);
  }
  if(sh.length&&shipped>ordered){
   add('PO-07','purchase','review','po_line',key,'Recorded shipment exceeds ordered quantity','Shipment totals exceed the recorded PO. A partial shipment below the PO is not automatically an error.','Review quantity tolerance, order amendment and receiving evidence.',{...obs,excess_qty:(shipped-ordered).toString()},src);
  }
  for(const i of inv){
   const invKey=JSON.stringify([val(i,'invoice_id'),val(i,'line_id')]),invoiceCurrency=val(i,'currency');
   if(invoiceCurrency!==currency){
    poIncomplete=true;
    add('PO-04','purchase','review','invoice_line',invKey,'Invoice and PO currencies differ','Unit-price comparison is not possible without an approved currency conversion policy.','Request agreed currency/FX evidence; no implied FX rate.',{po_currency:currency,invoice_currency:invoiceCurrency},[o,i]);continue;
   }
   const invoiceUnit=n(i,'unit_minor');if(invoiceUnit!==orderedUnit){
    const delta=(invoiceUnit-orderedUnit)*n(i,'invoiced_qty');
    add('PO-03','purchase',invoiceUnit>orderedUnit?'high':'review','invoice_line',invKey,'Invoice unit price differs from purchase order','Same-currency unit price differs from PO price. Nominal signed difference may overlap with quantity findings.','Confirm pricing terms, rebates, amendments and invoice completeness.',{po_unit_minor:orderedUnit.toString(),invoice_unit_minor:invoiceUnit.toString(),invoiced_qty:n(i,'invoiced_qty').toString(),currency},[o,i],{minor_units:delta.toString(),currency,basis:'Invoice quantity × signed (invoice unit price − PO unit price); not a proven saving.'});
   }
  }
 }
 const required=[['commercial_invoice','DOC-01'],['packing_list','DOC-02'],['bill_of_lading','DOC-03']] as const;
 let eligible=0;
 for(const sh of shipments){
  if(n(sh,'shipped_qty')<=0n)continue;
  eligible++;const shipment=val(sh,'shipment_id'),rows=docsByShipment.get(shipment)??[];
  for(const [kind,code] of required){
   const ds=rows.filter(d=>val(d,'document_kind')===kind),statuses=new Set(ds.map(d=>val(d,'evidence_status')));
   if(statuses.has('present')&&statuses.size===1)continue;
   docIncomplete=true;
   const status=!ds.length?'no_record':statuses.size>1?'mixed':String([...statuses][0]);
   add(code,'documents','review','shipment_document',JSON.stringify([shipment,kind]),'Shipment document evidence requires review','The latest structured document metadata does not establish that the required fixture evidence is present. No PDF or document contents were inspected.','Request or verify the applicable original document and document identifiers.',{document_kind:kind,evidence_status:status,document_records:String(ds.length)},[sh,...ds]);
  }
 }
 const coverage:Coverage[]=[
  {layer:'suppliers',records:suppliers.length,state:!suppliers.length?'not_evaluated':supplierIncomplete?'incomplete':'evaluated_available_records',note:'Certificate tracking only; applicability and validity require human review.'},
  {layer:'purchase',records:orders.length,state:!orders.length?'not_evaluated':poIncomplete?'incomplete':'evaluated_available_records',note:'Available linked records only; partial shipments, timing and coverage are not proof of liability.'},
  {layer:'documents',records:eligible,state:!eligible?'not_evaluated':docIncomplete?'incomplete':'evaluated_available_records',note:'Positive recorded shipments; structured invoice, packing list and BOL evidence only. Origin and POD are later layered checks.'}
 ];
 findings.sort((a,b)=>a.rule_code.localeCompare(b.rule_code)||a.subject.key.localeCompare(b.subject.key));
 return {findings,coverage};
}
