// Synthetic sources only, not actual CBSA/ERP/bank file formats.
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {SCHEMAS,VERSION,validatePacket,type Dataset,type Packet,type Row} from './contract.ts';
const root=new URL('../fixtures/',import.meta.url);
function packet(clean:boolean,tenant:string):Packet{
 const q=clean?500:1000,shipped=clean?500:980,received=clean?500:970,damage=clean?0:15,unit=clean?3000:2000;
 const duty=clean?45000:98000,tax=clean?77250:102900,fee=clean?15000:20000,freight=clean?90000:185000,insurance=clean?6000:8000;
 const id=clean?'002':'001',shipment='IC-2611-'+id,po='PO-SAMPLE-'+id,cad='CAD-SAMPLE-'+id,account='FICT-RM-01',statement='SOA-SAMPLE-'+id,inv='INV-SAMPLE-'+id;
 const data:Packet['datasets']={
 suppliers:[{supplier_id:'SUP-'+id,name:'Fictitious Supplier '+id,country:clean?'JP':'DE',certificate_status:clean?'present':'missing',certificate_expiry:clean?'2027-12-31':null}],
 purchase_orders:[{po_id:po,line_id:'1',supplier_id:'SUP-'+id,sku:'SKU-'+id,uom:'EA',ordered_qty:q,currency:'CAD',unit_minor:unit}],
 invoices:[{invoice_id:inv,line_id:'1',po_id:po,po_line_id:'1',sku:'SKU-'+id,uom:'EA',invoiced_qty:q,currency:'CAD',unit_minor:unit,line_minor:q*unit}],
 shipments:[{shipment_id:shipment,po_id:po,po_line_id:'1',sku:'SKU-'+id,uom:'EA',bill_of_lading:'BOL-SAMPLE-'+id,packed_qty:shipped,shipped_qty:shipped,eta:'2026-11-19',actual_arrival:clean?'2026-11-19':'2026-11-21'}],
 inspections:[{inspection_id:'INSP-'+id,shipment_id:shipment,sample_qty:50,defect_qty:clean?0:1,result:'pass',threshold:'0.05'}],
 documents:['commercial_invoice','packing_list','bill_of_lading','origin_evidence','signed_pod','inspection_report','supplier_certificate','statement','cad'].map((k,i)=>({document_id:'DOC-'+(i+1),shipment_id:shipment,document_kind:k,evidence_status:!clean&&['origin_evidence','signed_pod','supplier_certificate'].includes(k)?'missing':'present',record_version:1})),
 freight:[{freight_id:'FRT-'+id,shipment_id:shipment,quote_minor:clean?90000:150000,actual_minor:freight,currency:'CAD',extra_approval:clean?'not_applicable':'unapproved'}],
 customs:[{cad_id:cad,cad_version:1,shipment_id:shipment,account_ref:account,declared_qty:shipped,declared_value_minor:shipped*unit,duty_minor:duty,tax_minor:tax,currency:'CAD',origin_evidence:clean?'present':'missing',origin_country:clean?'JP':'DE'}],
 receipts:[{receipt_id:'GRN-'+id,shipment_id:shipment,sku:'SKU-'+id,uom:'EA',received_qty:received,damaged_qty:damage,accepted_qty:received-damage,signed_pod:clean?'present':'missing'}],
 statements:[{statement_id:statement,account_ref:account,period_start:'2026-11-01',period_end:'2026-11-30',currency:'CAD',opening_minor:0,closing_minor:clean?0:-20000}],
 postings:[
 {posting_id:'POST-DUTY',statement_id:statement,account_ref:account,reference:cad,posting_date:'2026-11-20',kind:'charge',signed_minor:duty,currency:'CAD'},
 {posting_id:'POST-TAX',statement_id:statement,account_ref:account,reference:cad,posting_date:'2026-11-20',kind:'charge',signed_minor:tax,currency:'CAD'},
 {posting_id:'POST-PAY',statement_id:statement,account_ref:account,reference:'BANK-PAY-1',posting_date:'2026-11-26',kind:'payment',signed_minor:-(duty+tax),currency:'CAD'},
 ...(!clean?[{posting_id:'POST-OTHER',statement_id:statement,account_ref:account,reference:'OTHER-CHARGE',posting_date:'2026-11-24',kind:'charge',signed_minor:30000,currency:'CAD'},{posting_id:'POST-CREDIT',statement_id:statement,account_ref:account,reference:'CREDIT-1',posting_date:'2026-11-28',kind:'credit',signed_minor:-50000,currency:'CAD'}]:[])],
 broker_lines:[
 {row_id:'BR-1',broker_invoice:'BRINV-'+id,fee_ref:cad+'-DUTY',cad_id:cad,kind:'duty_pass_through',currency:'CAD',amount_minor:duty},
 {row_id:'BR-2',broker_invoice:'BRINV-'+id,fee_ref:cad+'-TAX',cad_id:cad,kind:'tax_pass_through',currency:'CAD',amount_minor:tax},
 {row_id:'BR-3',broker_invoice:'BRINV-'+id,fee_ref:cad+'-FEE',cad_id:cad,kind:'service_fee',currency:'CAD',amount_minor:fee},
 ...(!clean?[{row_id:'BR-4',broker_invoice:'BRINV-'+id,fee_ref:cad+'-FEE',cad_id:cad,kind:'service_fee',currency:'CAD',amount_minor:fee}]:[])],
 ledger:[{ledger_id:'GL-1',account_ref:account,period_end:'2026-11-30',currency:'CAD',closing_minor:0}],
 payments:[{payment_id:'BANK-PAY-1',account_ref:account,reference:'BANK-PAY-1',date:'2026-11-26',currency:'CAD',amount_minor:duty+tax}],
 cost_policies:[{policy_id:'POL-1',version:1,shipment_id:shipment,currency:'CAD',basis:'accepted_units',tax_treatment:'recoverable',approved:clean}],
 cost_components:[['goods',inv,q*unit],['freight','FRT-'+id,freight],['duty',cad,duty],['insurance','INSURANCE-'+id,insurance],['brokerage',cad+'-FEE',fee]].map(([category,reference,minor],i)=>({component_id:'COST-'+i,shipment_id:shipment,category,reference,currency:'CAD',minor,review_status:clean?'approved':'pending'})) as Row[]
 };
 return {schema_version:VERSION,fixture_only:true,tenant_id:tenant,datasets:data};
}
function quote(v:unknown){const s=v===null?'':String(v);return '"'+s.replaceAll('"','""')+'"';}
for(const [name,clean,tenant] of [['exception',false,'TENANT-DEMO-A'],['clean',true,'TENANT-DEMO-B']] as const){
 const p=packet(clean,tenant);const errors=validatePacket(p);if(errors.length)throw Error(errors.join('\n'));
 const dir=new URL(name+'/',root);mkdirSync(dir,{recursive:true});
 const manifest=[];
 for(const d of Object.keys(SCHEMAS) as Dataset[]){
 const keys=Object.keys(SCHEMAS[d]);const csv=[keys.map(quote).join(','),...p.datasets[d].map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n')+'\r\n';
 const path=d+'.csv';writeFileSync(new URL(path,dir),csv);manifest.push({dataset:d,filename:path,row_count:p.datasets[d].length,sha256:createHash('sha256').update(csv).digest('hex'),format:'normalized_fixture_csv',tenant_id:tenant});
 }
 writeFileSync(new URL('packet.json',dir),JSON.stringify(p,null,2)+'\n');
 writeFileSync(new URL('manifest.json',dir),JSON.stringify({schema_version:VERSION,fixture_only:true,tenant_id:tenant,files:manifest},null,2)+'\n');
}
console.log('Generated 2 synthetic packets and 32 normalized source CSVs.');
