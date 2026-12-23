// W01 canonical normalized row contract. Original source rows remain separate.
// Synthetic fixture API only; production authentication, upload and tenancy enforcement are W02/W03.
export type RuleType='id'|'text'|'date'|'currency'|'country'|'qty'|'money'|'signed'|'decimal'|'bool'|'status';
export type Spec = Record<string,RuleType>;
export const VERSION='0.1.0';
export const LAYERS=[
 ['suppliers','Supplier management'],['purchase','Purchase orders'],['quality','Quality control'],
 ['documents','Document verification'],['logistics','Logistics control'],['customs','Customs compliance support'],
 ['warehouse','Warehouse reconciliation'],['finance','Financial reconciliation'],['cost','Landed cost'],['audit','Audit management']
] as const;
export const SCHEMAS={
 suppliers:{supplier_id:'id',name:'text',country:'country',certificate_status:'status',certificate_expiry:'date'},
 purchase_orders:{po_id:'id',line_id:'id',supplier_id:'id',sku:'id',uom:'id',ordered_qty:'qty',currency:'currency',unit_minor:'money'},
 invoices:{invoice_id:'id',line_id:'id',po_id:'id',po_line_id:'id',sku:'id',uom:'id',invoiced_qty:'qty',currency:'currency',unit_minor:'money',line_minor:'money'},
 shipments:{shipment_id:'id',po_id:'id',po_line_id:'id',sku:'id',uom:'id',bill_of_lading:'id',packed_qty:'qty',shipped_qty:'qty',eta:'date',actual_arrival:'date'},
 inspections:{inspection_id:'id',shipment_id:'id',sample_qty:'qty',defect_qty:'qty',result:'status',threshold:'decimal'},
 documents:{document_id:'id',shipment_id:'id',document_kind:'status',evidence_status:'status',record_version:'qty'},
 freight:{freight_id:'id',shipment_id:'id',quote_minor:'money',actual_minor:'money',currency:'currency',extra_approval:'status'},
 customs:{cad_id:'id',cad_version:'qty',shipment_id:'id',account_ref:'id',declared_qty:'qty',declared_value_minor:'money',duty_minor:'money',tax_minor:'money',currency:'currency',origin_evidence:'status',origin_country:'country'},
 receipts:{receipt_id:'id',shipment_id:'id',sku:'id',uom:'id',received_qty:'qty',damaged_qty:'qty',accepted_qty:'qty',signed_pod:'status'},
 statements:{statement_id:'id',account_ref:'id',period_start:'date',period_end:'date',currency:'currency',opening_minor:'signed',closing_minor:'signed'},
 postings:{posting_id:'id',statement_id:'id',account_ref:'id',reference:'id',posting_date:'date',kind:'status',signed_minor:'signed',currency:'currency'},
 broker_lines:{row_id:'id',broker_invoice:'id',fee_ref:'id',cad_id:'id',kind:'status',currency:'currency',amount_minor:'money'},
 ledger:{ledger_id:'id',account_ref:'id',period_end:'date',currency:'currency',closing_minor:'signed'},
 payments:{payment_id:'id',account_ref:'id',reference:'id',date:'date',currency:'currency',amount_minor:'money'},
 cost_policies:{policy_id:'id',version:'qty',shipment_id:'id',currency:'currency',basis:'status',tax_treatment:'status',approved:'bool'},
 cost_components:{component_id:'id',shipment_id:'id',category:'status',reference:'id',currency:'currency',minor:'money',review_status:'status'}
} as const satisfies Record<string,Spec>;
export type Dataset=keyof typeof SCHEMAS;
export type Cell=string|number|boolean|null;
export type Row=Record<string,Cell>;
export type Packet={schema_version:string,fixture_only:true,tenant_id:string,datasets:Record<Dataset,Row[]>};
export const DATASET_LAYERS:Record<Dataset,readonly string[]>={
 suppliers:['suppliers'],purchase_orders:['purchase'],invoices:['purchase','documents','cost'],shipments:['documents','logistics','warehouse'],
 inspections:['quality'],documents:['documents','audit'],freight:['logistics','cost'],customs:['customs','finance','cost'],receipts:['warehouse','quality','audit'],
 statements:['finance'],postings:['finance'],broker_lines:['finance','cost'],ledger:['finance'],payments:['finance'],cost_policies:['cost'],cost_components:['cost']
};
const ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
export function validCell(k:RuleType,x:Cell):boolean {
 if(x===null)return false;
 switch(k){
 case 'id':return typeof x==='string'&&ID.test(x);
 case 'text':return typeof x==='string'&&x.trim().length>0&&x.length<=250;
 case 'date':return typeof x==='string'&&DATE.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 case 'currency':return typeof x==='string'&&/^[A-Z]{3}$/.test(x);
 case 'country':return typeof x==='string'&&/^[A-Z]{2}$/.test(x);
 case 'qty':case 'money':return typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
 case 'signed':return typeof x==='number'&&Number.isSafeInteger(x);
 case 'decimal':return typeof x==='string'&&/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(x);
 case 'bool':return typeof x==='boolean';
 case 'status':return typeof x==='string'&&/^[a-z][a-z0-9_]{0,49}$/.test(x);
 }
}
const nullable=new Set(['suppliers.certificate_expiry','shipments.actual_arrival']);
export const nullableField=(dataset:Dataset,key:string)=>nullable.has(dataset+'.'+key);
const allowed:Record<string, Set<string>>=Object.fromEntries(Object.entries({
 'suppliers.certificate_status':['present','missing','unknown','expired'],
 'inspections.result':['pass','fail','pending','unknown'],
 'documents.document_kind':['commercial_invoice','packing_list','bill_of_lading','origin_evidence','signed_pod','inspection_report','supplier_certificate','statement','cad'],
 'documents.evidence_status':['present','missing','unknown'],
 'freight.extra_approval':['approved','unapproved','unknown','not_applicable'],
 'customs.origin_evidence':['present','missing','unknown'],
 'receipts.signed_pod':['present','missing','unknown'],
 'postings.kind':['charge','payment','credit','adjustment'],
 'broker_lines.kind':['duty_pass_through','tax_pass_through','service_fee'],
 'cost_policies.basis':['accepted_units','weight','value'],
 'cost_policies.tax_treatment':['recoverable','nonrecoverable','unknown'],
 'cost_components.category':['goods','freight','duty','insurance','brokerage','tax','other'],
 'cost_components.review_status':['approved','pending','excluded']
}).map(([k,v])=>[k,new Set(v)]));
export function validateRow(dataset:Dataset,row:Row):string[]{
 const errors:string[]=[];
 const fields:Spec=SCHEMAS[dataset]; if(!fields)return ['unknown dataset'];
 if(!row||typeof row!=='object'||Array.isArray(row))return ['row must be an object'];
 for(const key of Object.keys(row))if(!(key in fields))errors.push('unexpected '+key);
 for(const [key,type] of Object.entries(fields)){
  const value=row[key]; const path=dataset+'.'+key;
  if(value===null&&nullable.has(path))continue;
  if(value===undefined||!validCell(type,value))errors.push('invalid '+key);
  else if(allowed[path]&&!allowed[path].has(String(value)))errors.push('unsupported '+key);
 }
 if(dataset==='inspections'&&Number(row.defect_qty)>Number(row.sample_qty))errors.push('defect exceeds sample');
 if(dataset==='receipts'&&Number(row.received_qty)-Number(row.damaged_qty)!==Number(row.accepted_qty))errors.push('receipt disposition does not reconcile');
 if(dataset==='invoices'&&BigInt(Number.isSafeInteger(row.invoiced_qty)?Number(row.invoiced_qty):0)*BigInt(Number.isSafeInteger(row.unit_minor)?Number(row.unit_minor):0)!==BigInt(Number.isSafeInteger(row.line_minor)?Number(row.line_minor):0))errors.push('invoice line arithmetic differs');
 if(dataset==='postings'&&((row.kind==='charge'&&Number(row.signed_minor)<0)||(['payment','credit'].includes(String(row.kind))&&Number(row.signed_minor)>0)))errors.push('posting sign mismatch');
 if(dataset==='statements'&&String(row.period_start)>String(row.period_end))errors.push('period invalid');
 if(dataset==='suppliers'&&row.certificate_status==='present'&&row.certificate_expiry===null)errors.push('certificate expiry missing');
 if(['documents','customs','cost_policies'].includes(dataset)&&Number(row[dataset==='documents'?'record_version':dataset==='customs'?'cad_version':'version'])<1)errors.push('version must be positive');
 return errors;
}
const PK:Record<Dataset,string[]>={
 suppliers:['supplier_id'],purchase_orders:['po_id','line_id'],invoices:['invoice_id','line_id'],shipments:['shipment_id'],inspections:['inspection_id'],documents:['document_id','record_version'],freight:['freight_id'],customs:['cad_id','cad_version'],receipts:['receipt_id'],statements:['statement_id'],postings:['posting_id'],broker_lines:['row_id'],ledger:['ledger_id'],payments:['payment_id'],cost_policies:['policy_id','version'],cost_components:['component_id']
};
export function canonicalKey(dataset:Dataset,row:Row):string {
 if(!Object.hasOwn(PK,dataset)||validateRow(dataset,row).length)throw Error('invalid canonical row');
 return JSON.stringify(PK[dataset].map(k=>row[k]));
}
export function validatePacket(packet:Packet):string[]{
 const errors:string[]=[];
 if(packet?.schema_version!==VERSION||packet?.fixture_only!==true||!validCell('id',packet?.tenant_id))return ['invalid packet envelope; synthetic only'];
 if(!packet.datasets||typeof packet.datasets!=='object'||Array.isArray(packet.datasets))return ['missing datasets'];
 for(const d of Object.keys(packet.datasets))if(!(d in SCHEMAS))errors.push('unknown dataset '+d);
 for(const d of Object.keys(SCHEMAS) as Dataset[]){
 const rows=packet.datasets[d];if(!Array.isArray(rows)){errors.push(d+': missing dataset');continue;}
 const seen=new Set<string>();
 for(const [i,row] of rows.entries()){
 const err=validateRow(d,row); errors.push(...err.map(e=>d+'['+i+']: '+e));if(err.length)continue;
 const key=JSON.stringify(PK[d].map(k=>row[k]));if(seen.has(key))errors.push(d+': duplicate primary key '+key);seen.add(key);
 }
 }
 if(errors.length)return errors;
 const has=(d:Dataset,m:Record<string,Cell>)=>packet.datasets[d].some(r=>Object.entries(m).every(([k,v])=>r[k]===v));
 const fk=(d:Dataset,row:Row,target:Dataset,m:Record<string,Cell>)=>{if(!has(target,m))errors.push(d+': missing '+target+' reference '+JSON.stringify(m));};
 for(const r of packet.datasets.purchase_orders)fk('purchase_orders',r,'suppliers',{supplier_id:r.supplier_id});
 for(const d of ['invoices','shipments'] as const)for(const r of packet.datasets[d])fk(d,r,'purchase_orders',{po_id:r.po_id,line_id:r.po_line_id,sku:r.sku,uom:r.uom});
 for(const d of ['inspections','documents','freight','customs','receipts','cost_policies','cost_components'] as const)for(const r of packet.datasets[d])fk(d,r,'shipments',{shipment_id:r.shipment_id});
 for(const r of packet.datasets.receipts)fk('receipts',r,'shipments',{shipment_id:r.shipment_id,sku:r.sku,uom:r.uom});
 for(const r of packet.datasets.postings)fk('postings',r,'statements',{statement_id:r.statement_id,account_ref:r.account_ref,currency:r.currency});
 for(const r of packet.datasets.broker_lines)fk('broker_lines',r,'customs',{cad_id:r.cad_id,currency:r.currency});
 return errors;
}
export function tenantKey(tenant:string,dataset:Dataset,pk:string):string{
 if(!validCell('id',tenant)||!(dataset in SCHEMAS)||!pk)throw Error('invalid scoped identifier');
 return JSON.stringify([tenant,dataset,pk]);
}
