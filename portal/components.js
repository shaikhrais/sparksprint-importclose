'use strict';
// Shared browser-only presentation. No third-party scripts, data uploads or network endpoints.
const isHostedReplay=()=>document.documentElement.dataset.hostedReplay==='true';
function illustration(file,alt,cls='support-art'){
 const image=el('img',undefined,cls);image.src='/'+file;image.alt=alt;image.width=900;image.height=600;image.decoding='async';return image;
}
function illustratedIntro(title,desc,file,alt){
 return add(el('div',undefined,'illustrated-intro'),add(el('div'),el('h2',title),el('p',desc)),illustration(file,alt));
}
function metricAction(card,target,label,layer=null){
 const b=button(label,()=>{if(layer){openLayer(layer);return}if(target==='issues')filter='all';changeView(target)},'metric-link');b.setAttribute('aria-label',label);card.append(b);return card;
}
function routeJourney(){
 const recorded=costRows()[0],steps=[
  ['Supplier','Purchase orders and invoices','purchase'],
  ['In transit','Shipment and freight evidence','logistics'],
  ['Customs','Declaration and broker evidence','customs'],
  ['Warehouse','Receipts and inspection evidence','warehouse'],
  ['Reconciliation','Landed cost and review','cost']
 ];
 const route=el('ol',undefined,'journey-map'),info=el('div',undefined,'journey-info');
 const choices=[];
 for(const [title,desc,target] of steps){
  const choice=button(title,()=>{for(const c of choices)c.setAttribute('aria-pressed',String(c===choice));info.replaceChildren(el('strong',title),el('p',desc),button('Open related records',()=>{if(target==='cost')changeView('cost');else openLayer(target)}));},'journey-stop');
  choice.setAttribute('aria-pressed','false');choices.push(choice);route.append(add(el('li'),el('span',String(choices.length),'journey-index'),choice));
 }
 choices[0].click();
 return panel('Shipment journey',el('p',(recorded?recorded.shipment_id+' · ':'')+'Illustrative route stages; no GPS, verified port or live tracking.'),route,info);
}
function costFlow(c){
 if(!c||c.total_minor===null||!c.currency)return panel('Landed cost flow',el('p','Run reconciliation with sufficient evidence to display the cost flow.','empty'));
 const values=c.components.filter(x=>x.disposition==='included'&&x.currency===c.currency&&Number(x.minor)>0);
 const total=Number(c.total_minor),sum=values.reduce((n,x)=>n+Number(x.minor),0);
 // Do not show an invented flow when components cannot explain the published total.
 if(!Number.isSafeInteger(total)||total<=0||sum!==total)return panel('Landed cost flow',el('p','Cost components do not support a proportional flow.','empty'));
 const group=new Map();for(const x of values)group.set(x.category,(group.get(x.category)||0)+Number(x.minor));
 const entries=[...group.entries()],colors=['#176c60','#267a99','#d3a13b','#6b80c3','#ae6c44','#58716b','#a45d85'];
 const canvas=el('canvas',undefined,'sankey-canvas');canvas.width=720;canvas.height=180;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Proportional included cost components flowing into '+money(c.total_minor,c.currency)+'; values also listed below.');
 const distribution=el('div',undefined,'cost-distribution');distribution.hidden=true;distribution.setAttribute('role','img');distribution.setAttribute('aria-label','Proportional included cost distribution; exact values listed below');
 entries.forEach(([k,v],i)=>{const segment=el('span');segment.style.flexGrow=String(v);segment.style.backgroundColor=colors[i%colors.length];segment.title=phrase(k)+' · '+(v/total*100).toFixed(1)+'%';distribution.append(segment)});
 const switcher=el('div',undefined,'component-switch'),flowMode=button('Flow',()=>setMode(false)),barMode=button('Breakdown',()=>setMode(true));
 function setMode(bar){canvas.hidden=bar;distribution.hidden=!bar;flowMode.setAttribute('aria-pressed',String(!bar));barMode.setAttribute('aria-pressed',String(bar))}switcher.append(flowMode,barMode);setMode(false);
 const controls=el('div',undefined,'flow-legend'),detail=el('p',undefined,'muted');detail.setAttribute('aria-live','polite');let selected=-1;
 const paint=()=>{const ctx=canvas.getContext('2d');if(!ctx)return;ctx.clearRect(0,0,720,180);const left=22,right=682,gap=entries.length>1?Math.min(17,72/(entries.length-1)):0,sourceHeight=88;let sy=(180-sourceHeight-(entries.length-1)*gap)/2,ty=(180-sourceHeight)/2;
  entries.forEach(([category,amount],i)=>{const sh=sourceHeight*amount/total,th=sourceHeight*amount/total,color=colors[i%colors.length];ctx.globalAlpha=selected===-1||selected===i?0.72:0.12;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(left+14,sy);ctx.bezierCurveTo(250,sy,450,ty,right,ty);ctx.lineTo(right,ty+th);ctx.bezierCurveTo(450,ty+th,250,sy+sh,left+14,sy+sh);ctx.closePath();ctx.fill();ctx.globalAlpha=selected===-1||selected===i?1:0.23;ctx.fillRect(left,sy,14,Math.max(1,sh));ctx.fillRect(right,ty,14,Math.max(1,th));sy+=sh+gap;ty+=th;});ctx.globalAlpha=1;};
 const choose=i=>{selected=i;for(const [j,b] of [...controls.children].entries())b.setAttribute('aria-pressed',String(j===i+1));for(const [j,segment] of [...distribution.children].entries())segment.classList.toggle('dimmed',i>=0&&i!==j);detail.textContent=i<0?'Total included: '+money(c.total_minor,c.currency):phrase(entries[i][0])+': '+money(entries[i][1],c.currency)+' · '+(entries[i][1]/total*100).toFixed(1)+'% of included cost';paint()};
 controls.append(button('All included costs',()=>choose(-1),'flow-choice flow-all'));
 entries.forEach(([k,v],i)=>{const b=button('',()=>choose(i),'flow-choice');b.setAttribute('aria-label',phrase(k)+' · '+money(v,c.currency));const sw=el('span',undefined,'cost-swatch');sw.style.backgroundColor=colors[i%colors.length];b.append(add(el('span',undefined,'cost-key'),sw,el('span',phrase(k))),add(el('span',undefined,'cost-value'),el('strong',money(v,c.currency)),el('small',(v/total*100).toFixed(1)+'%')));controls.append(b)});
 choose(-1);
 return add(el('section',undefined,'panel cost-panel'),add(el('div',undefined,'panel-heading'),add(el('div'),el('h2','Landed cost flow'),el('p','Included costs only · '+phrase(c.state),'muted')),button('Details',()=>changeView('cost'),'text-action')),switcher,canvas,distribution,controls,detail);
}
function quantityComparison(){
 const c=costRows()[0];if(!c)return panel('Quantity reconciliation',el('p','Awaiting a published sample report.','empty'));
 const f=findings().find(f=>f.subject?.key===c.shipment_id&&f.observed?.shipped_qty!==undefined&&f.observed?.received_qty!==undefined);
 const readings=[['Shipped',f?.observed.shipped_qty],['Received',f?.observed.received_qty],['Accepted',c.accepted_qty]];const known=readings.filter(([,n])=>n!==null&&n!==undefined&&/^\d+$/.test(String(n))).map(([,n])=>Number(n));const max=Math.max(1,...known);
 const list=el('div',undefined,'quantity-bars');for(const [label,value] of readings){const ok=value!==undefined&&value!==null&&/^\d+$/.test(String(value));const row=add(el('div',undefined,'quantity-row'),add(el('div',undefined,'quantity-label'),el('strong',label),el('span',ok?num(value)+' '+c.uom:'Not in published summary')));if(ok){const meter=el('meter');meter.min=0;meter.max=max;meter.value=Number(value);meter.setAttribute('aria-label',label+' units');row.append(meter)}list.append(row)}
 const deltas=el('div',undefined,'quantity-deltas');
 for(const [label,a,b] of [['Shipped − received',readings[0][1],readings[1][1]],['Received − accepted',readings[1][1],readings[2][1]]])if([a,b].every(v=>v!==null&&v!==undefined&&/^\d+$/.test(String(v))))deltas.append(add(el('div'),el('small',label),el('strong',num(BigInt(a)-BigInt(b))+' '+c.uom)));
 return panel('Quantity reconciliation',list,deltas,el('p','Differences are review candidates, not confirmed physical losses. Unavailable values are not inferred.','muted'));
}
function sampleBatchZone(start){
 const zone=el('section',undefined,'sample-drop-zone'),token=el('div','16 bundled CSV files','sample-token'),feedback=el('p','Drag the bundled sample batch here, or use the button. No personal or actual business files allowed.','muted');
 token.draggable=true;token.addEventListener('dragstart',event=>{event.dataTransfer.setData('application/x-importclose-bundled','fixture-batch');event.dataTransfer.effectAllowed='copy'});
 zone.addEventListener('dragover',event=>{event.preventDefault();zone.classList.add('drag-active')});zone.addEventListener('dragleave',()=>zone.classList.remove('drag-active'));
 zone.addEventListener('drop',event=>{event.preventDefault();zone.classList.remove('drag-active');if(event.dataTransfer.files.length||event.dataTransfer.getData('application/x-importclose-bundled')!=='fixture-batch'){feedback.textContent='External files and data are rejected. Only the bundled sample batch may be staged.';zone.dataset.validation='rejected';return}useBatch()});
 const useBatch=()=>{zone.dataset.validation='accepted';feedback.textContent='Bundled batch accepted for sample processing. Staging result appears in the workflow.';start()};
 zone.dataset.validation='ready';feedback.setAttribute('role','status');zone.append(el('h3','Sample batch intake'),token,button('Use bundled CSV batch',useBatch,'primary'),feedback);return zone;
}
function activityTimeline(events){
 const list=el('ol',undefined,'audit-timeline');
 for(const event of events){const t=el('time',new Date(event.occurred_at).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'}));t.dateTime=event.occurred_at;const detail=el('details');detail.append(add(el('summary'),el('strong',phrase(event.category)),t),add(el('div',undefined,'audit-event-detail'),el('p','Role: '+phrase(event.role)),el('p','Outcome: '+phrase(event.outcome))));list.append(add(el('li'),detail))}
 return list;
}
function responsiveNav(){
 const nav=$('nav'),toggle=$('nav-toggle');if(!toggle)return;
 const small=()=>matchMedia('(max-width: 850px)').matches;
 const set=expanded=>{nav.classList.toggle('nav-collapsed',!expanded);toggle.setAttribute('aria-expanded',String(expanded));};
 toggle.addEventListener('click',()=>{if(nav.hidden)return;const expanded=nav.classList.contains('nav-collapsed');set(expanded);if(expanded){window.scrollTo({top:0,behavior:'instant'});nav.querySelector('[aria-current=page]')?.focus({preventScroll:true})}});
 nav.addEventListener('click',e=>{if(small()&&e.target.closest('[data-view]')&&!busy){set(false);$('page-title').focus({preventScroll:true});}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&small()&&!nav.classList.contains('nav-collapsed')){set(false);toggle.focus()}});
 matchMedia('(max-width: 850px)').addEventListener('change',()=>set(false));
}

// Each illustrated service group links to the real layer-specific outputs and relevant workflow.
// Copy is descriptive, not a claim that sample records establish compliance.
const serviceGroups=[
 {title:'Supplier, order & documents',desc:'Establish the commercial records before shipment.',image:'document-illustration.png',alt:'Generated illustration of a workstation validating import documents',items:[
 ['suppliers','Check recorded supplier certificate completeness and expiry.','Supplier master, certificate status and expiry.','issues'],
 ['purchase','Compare ordered, invoiced and shipped quantities and prices.','Purchase orders, invoices and shipment references.','issues'],
 ['documents','Check document presence and inspect recorded extraction.','Commercial invoice, packing list and shipping documents.','ocr']
 ]},
 {title:'Delivery, quality & customs',desc:'Compare recorded movement and accepted goods.',image:'port-illustration.png',alt:'Generated illustration of a Canadian port with containers, goods and warehouse',items:[
 ['logistics','Compare billed freight against quotes and recorded approvals.','Shipment dates, freight quote and actual charges.','issues'],
 ['customs','Flag declaration and origin-evidence gaps for human review.','Declaration records and origin evidence.','issues'],
 ['warehouse','Compare shipped, received, damaged and accepted quantities.','Receipt, shipment and proof-of-delivery records.','issues'],
 ['quality','Check inspection results and recorded warehouse damage.','Inspection results, sample quantity and receipt damage.','issues']
 ]},
 {title:'Financial close & audit',desc:'Connect costs and statements to evidence for review.',image:'integration-illustration.png',alt:'Generated illustration of a reconciliation server linking multiple data sources',items:[
 ['finance','Compare statements, postings, broker fees, payments and ledger records.','Statements, postings, ledger, broker and payment references.','issues'],
 ['cost','Calculate policy-based landed cost and cost per accepted unit.','Cost components, policy, receipts and currency.','cost'],
 ['audit','Check whether key evidence metadata is available and inspect reports.','Proof of delivery, inspection and statement evidence.','exports']
 ]}
];
function serviceCoverage(){
 const summary=rollup()?.layer_summary??[],coverage=reports().flatMap(r=>r.coverage??[]),root=panel('Service-layer coverage',el('p','Ten connected checks across three stages. Recorded evidence is not a compliance determination.'));
 const groups=el('div',undefined,'service-group-filters'),cards=el('div',undefined,'service-cards'),filterButtons=[],count=el('p',undefined,'muted');
 count.setAttribute('aria-live','polite');
 const apply=group=>{let visible=0;for(const card of cards.children){card.hidden=group!=='all'&&card.dataset.group!==group;if(!card.hidden)visible++}for(const b of filterButtons)b.setAttribute('aria-pressed',String(b.dataset.group===group));count.textContent=visible+' of 10 services'};
 const all=button('All services',()=>apply('all'),'secondary');all.dataset.group='all';filterButtons.push(all);
 for(const [index,group] of serviceGroups.entries()){
  const key=String(index),section=button('',()=>apply(key),'service-group service-group-intro');section.dataset.group=key;section.append(illustration(group.image,group.alt,'service-art'),add(el('div'),el('strong',group.title),el('small',group.items.length+' services')));filterButtons.push(section);groups.append(section);
  for(const [id,description,inputs,target] of group.items){
   const v=summary.find(x=>x.layer===id),c=coverage.find(x=>x.layer===id),card=el('article',undefined,'service-card');card.id='service-'+id;card.dataset.group=key;card.classList.toggle('service-selected',selectedLayer===id);
   const heading=el('h3',name(id));heading.tabIndex=-1;
   const count=v?.candidate_count,actions=el('div',undefined,'service-actions');
   if(target!=='issues')actions.append(button(target==='ocr'?'Open document verification':target==='cost'?'Open landed cost':'Open review reports',()=>changeView(target),'primary'));
   const find=button(count===undefined?'Check candidate availability':count===0?'View candidate status':count===1?'View 1 candidate':'View '+count+' candidates',()=>{filter=id;changeView('issues')},target==='issues'?'primary':'secondary');
   // A zero-count service has useful context, never an unlabeled dead end.
   actions.append(find);
   const evidence=el('details',undefined,'service-inputs');evidence.open=selectedLayer===id;evidence.append(el('summary','Evidence & checks'),el('p',description),el('p',inputs),...(c?.note?[el('p',c.note,'muted')]:[]));
   card.append(add(el('div',undefined,'service-card-top'),heading,badge(v?phrase(v.state):'Not evaluated',v?.state==='evaluated_available_records'?'good':'warn')),add(el('div',undefined,'service-stats'),add(el('div'),el('strong',v?num(v.records):'—'),el('small','Coverage records')),add(el('div'),el('strong',count??'—'),el('small','Candidates'))),evidence,actions);
   cards.append(card);
  }
 }
 root.append(groups,add(el('div',undefined,'service-filter-bar'),all,count),cards);apply('all');return root;
}

// The same layout control is used by the local canvas review and hosted read-only scan.
function ocrLayoutControls(split){
 const wide=button('Responsive comparison',()=>set(false)),stack=button('Stacked comparison',()=>set(true));
 function set(value){split.classList.toggle('ocr-stacked',value);wide.setAttribute('aria-pressed',String(!value));stack.setAttribute('aria-pressed',String(value))}set(false);
 return add(el('div',undefined,'component-switch'),wide,stack);
}
