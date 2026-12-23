'use strict';
// Shared browser-only presentation. No third-party scripts, data uploads or network endpoints.
const isHostedReplay=()=>document.documentElement.dataset.hostedReplay==='true';
function illustration(file,alt,cls='support-art'){
 const image=el('img',undefined,cls);image.src='/'+file;image.alt=alt;image.width=900;image.height=600;image.decoding='async';return image;
}
function illustratedIntro(title,desc,file,alt){
 return add(el('div',undefined,'illustrated-intro'),add(el('div'),el('h2',title),el('p',desc)),illustration(file,alt));
}
function metricAction(card,target,label){
 const b=button(label,()=>{if(target==='issues')filter='all';changeView(target)},'metric-link');b.setAttribute('aria-label',label);card.append(b);return card;
}
function routeJourney(){
 const recorded=costRows()[0],steps=[
  ['Supplier','Purchase orders and invoices','layers'],
  ['In transit','Shipment and freight evidence','layers'],
  ['Customs','Declaration and broker evidence','layers'],
  ['Warehouse','Receipts and inspection evidence','issues'],
  ['Reconciliation','Landed cost and review','cost']
 ];
 const route=el('ol',undefined,'journey-map'),info=el('div',undefined,'journey-info');
 const choices=[];
 for(const [title,desc,target] of steps){
  const choice=button(title,()=>{for(const c of choices)c.setAttribute('aria-pressed',String(c===choice));info.replaceChildren(el('strong',title),el('p',desc),button('Open related records',()=>{if(target==='issues')filter='warehouse';changeView(target)}));},'journey-stop');
  choice.setAttribute('aria-pressed','false');choices.push(choice);route.append(add(el('li'),choice));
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
 const canvas=el('canvas',undefined,'sankey-canvas');canvas.width=900;canvas.height=320;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Proportional included cost components flowing into '+money(c.total_minor,c.currency)+'; values also listed below.');
 const controls=el('div',undefined,'flow-legend'),detail=el('p',undefined,'muted');detail.setAttribute('aria-live','polite');let selected=-1;
 const paint=()=>{const ctx=canvas.getContext('2d');if(!ctx)return;ctx.clearRect(0,0,900,320);const totalHeight=248,left=20,right=862,gap=8,sourceHeight=totalHeight-(entries.length-1)*gap;let sy=35,ty=35;
  entries.forEach(([category,amount],i)=>{const sh=sourceHeight*amount/total,th=sourceHeight*amount/total,color=colors[i%colors.length];ctx.globalAlpha=selected===-1||selected===i?0.88:0.16;ctx.fillStyle=color;ctx.fillRect(left,sy,14,sh);ctx.beginPath();ctx.moveTo(left+14,sy);ctx.bezierCurveTo(340,sy,530,ty,right,ty);ctx.lineTo(right,ty+th);ctx.bezierCurveTo(530,ty+th,340,sy+sh,left+14,sy+sh);ctx.closePath();ctx.fill();ctx.fillRect(right,ty,14,th);sy+=sh+gap;ty+=th;});ctx.globalAlpha=1;};
 const choose=i=>{selected=i;for(const [j,b] of [...controls.children].entries())b.setAttribute('aria-pressed',String(j===i+1));detail.textContent=i<0?'Total included: '+money(c.total_minor,c.currency):phrase(entries[i][0])+': '+money(entries[i][1],c.currency)+' · '+(entries[i][1]/total*100).toFixed(1)+'% of included cost';paint()};
 controls.append(button('All included costs',()=>choose(-1),'flow-choice'));
 entries.forEach(([k,v],i)=>controls.append(button(phrase(k)+' · '+money(v,c.currency),()=>choose(i),'flow-choice')));
 choose(-1);
 return panel('Landed cost flow',el('p','Included components flow into the published provisional or reviewed-input total. Excluded costs are not included.'),canvas,controls,detail);
}
function quantityComparison(){
 const c=costRows()[0];if(!c)return panel('Quantity reconciliation',el('p','Awaiting a published sample report.','empty'));
 const f=findings().find(f=>f.subject?.key===c.shipment_id&&f.observed?.shipped_qty!==undefined&&f.observed?.received_qty!==undefined);
 const readings=[['Shipped',f?.observed.shipped_qty],['Received',f?.observed.received_qty],['Accepted',c.accepted_qty]];const known=readings.filter(([,n])=>n!==null&&n!==undefined&&/^\d+$/.test(String(n))).map(([,n])=>Number(n));const max=Math.max(1,...known);
 const list=el('div',undefined,'quantity-bars');for(const [label,value] of readings){const ok=value!==undefined&&value!==null&&/^\d+$/.test(String(value));const row=add(el('div',undefined,'quantity-row'),add(el('div',undefined,'quantity-label'),el('strong',label),el('span',ok?num(value)+' '+c.uom:'Not in published summary')));if(ok){const meter=el('meter');meter.min=0;meter.max=max;meter.value=Number(value);meter.setAttribute('aria-label',label+' units');row.append(meter)}list.append(row)}
 return panel('Quantity reconciliation',list,el('p','Differences are review candidates, not confirmed physical losses. Unavailable values are not inferred.','muted'));
}
function sampleBatchZone(start){
 const zone=el('section',undefined,'sample-drop-zone'),token=el('div','16 bundled CSV files','sample-token'),feedback=el('p','Drag the bundled sample batch here, or use the button. No personal or actual business files allowed.','muted');
 token.draggable=true;token.addEventListener('dragstart',event=>{event.dataTransfer.setData('application/x-importclose-bundled','fixture-batch');event.dataTransfer.effectAllowed='copy'});
 zone.addEventListener('dragover',event=>{event.preventDefault();zone.classList.add('drag-active')});zone.addEventListener('dragleave',()=>zone.classList.remove('drag-active'));
 zone.addEventListener('drop',event=>{event.preventDefault();zone.classList.remove('drag-active');if(event.dataTransfer.files.length||event.dataTransfer.getData('application/x-importclose-bundled')!=='fixture-batch'){feedback.textContent='External files and data are rejected. Only the bundled sample batch may be staged.';return}start()});
 feedback.setAttribute('role','status');zone.append(el('h3','Sample batch intake'),token,button('Use bundled CSV batch',start,'primary'),feedback);return zone;
}
function activityTimeline(events){
 const list=el('ol',undefined,'audit-timeline');
 for(const event of events){const t=el('time',new Date(event.occurred_at).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'}));t.dateTime=event.occurred_at;list.append(add(el('li'),add(el('div'),el('strong',phrase(event.category)),el('p',phrase(event.role)+' · '+phrase(event.outcome),'muted')),t))}
 return list;
}
function responsiveNav(){
 const nav=$('nav'),toggle=$('nav-toggle');if(!toggle)return;
 const update=()=>{const collapsed=nav.classList.toggle('nav-collapsed');toggle.setAttribute('aria-expanded',String(!collapsed));toggle.textContent=collapsed?'☰ Menu':'☰ Menu'};
 toggle.addEventListener('click',update);
}
