'use strict';
// Static presentation: replayed API results and local synthetic file samples only.
async function staticIntegrationView(){
 const root=$('content'),current=data;
 const q=await api('/preview/integrations');
 if(!root.isConnected||view!=='integrations'||data!==current)return;
 const cards=add(el('div',undefined,'grid'),metric('Connector families',q.provider_families,'Read-only mock adapters'),metric('CSV sources',q.source_files,'Hashes verified'),metric('Normalized rows',q.canonical_rows,'From actual local rehearsal'),metric('Connector pages',q.pages,'Mock pagination'));
 const tableRows=q.providers.map(p=>[phrase(p.name),p.datasets.map(phrase).join(', '),badge('Mock verified','good'),badge('Not connected','warn')]);
 root.replaceChildren(panel('Integration readiness',el('p','These are measured results from the local connector rehearsal, not live provider connections. No APIs, passwords or customer accounts are accepted.'),cards,table(['Provider family','Sample source datasets','Local test','External connection'],tableRows),el('p','Source lineage and tenant isolation verified. Duplicate upload, promotion and reconciliation checks passed. Real customer/provider authorization and actual schema validation remain required.'))); 
}
function staticSourcePanel(){
 const target=el('div');target.append(panel('Sample data entry',el('p','Explore the exact bundled fictional CSV records. Use the processing controls to stage, map and reconcile them. Real uploads and free-text customer records are not accepted.')));
 api('/preview/sources').then(sources=>{
  if(!target.isConnected)return;
  const select=el('select');select.setAttribute('aria-label','Select a sample source dataset');for(const d of sources){const option=el('option',phrase(d.dataset)+' · '+d.rows.length+' rows');option.value=d.dataset;select.append(option)}
  const details=el('div');const show=()=>{const d=sources.find(r=>r.dataset===select.value);details.replaceChildren(el('p',d.filename+' · '+d.rows.length+' bundled sample rows','muted'),table(d.headers,d.rows))};
  select.addEventListener('change',show);show();target.replaceChildren(panel('Sample data entry',el('p','Browse the exact generated CSV values. No real files or free text may be entered.'),add(el('div',undefined,'controls'),select),details));
 }).catch(e=>{if(target.isConnected)target.append(el('p',e.message,'empty'))});
 return target;
}
const originalRender=render;
render=function(){
 if(view==='integrations'){staticIntegrationView().catch(e=>$('content').replaceChildren(panel('Integration readiness',el('p',e.message,'empty'))));return;}
 originalRender();
 if(view==='process'&&data?.mode==='admin'){
  const main=$('content').firstElementChild;
  main.firstElementChild.append(button('Restart sample processing',()=>task(async()=>{await api('/preview/reset','POST',{});await refresh();status('Sample replay reset to empty. Start with the 16 bundled files.')}),'secondary'));
  const date=$('as-of');if(date){date.min=data.as_of;date.max=data.as_of;}
  main.append(staticSourcePanel());
 }
};
const integrationNav=button('Integrations',()=>{if(!busy)changeView('integrations')},'nav-btn');
integrationNav.dataset.view='integrations';
$('nav').insertBefore(integrationNav,$('nav').querySelector('[data-view="process"]'));
