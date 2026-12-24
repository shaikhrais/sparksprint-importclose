'use strict';
// Static presentation: replayed API results and local synthetic file samples only.
async function staticIntegrationView(){
 const root=$('content'),current=data;
 const q=await api('/preview/integrations');
 if(!root.isConnected||view!=='integrations'||data!==current)return;
 const cards=add(el('div',undefined,'grid'),metric('Connector families',q.provider_families,'Read-only mock adapters'),metric('CSV sources',q.source_files,'Hashes verified'),metric('Normalized rows',q.canonical_rows,'From actual local rehearsal'),metric('Connector pages',q.pages,'Mock pagination'));
 const providers=el('div',undefined,'integration-cards');
 for(const p of q.providers){const details=el('details');details.append(el('summary','View sample datasets'),el('p',p.datasets.map(phrase).join(', ')));providers.append(add(el('article',undefined,'integration-card'),el('h3',phrase(p.name)),badge('Mock verified','good'),badge('Not connected','warn'),el('p',p.datasets.length+' sample datasets'),details));}
 root.replaceChildren(panel('Integration readiness',illustratedIntro('Five provider families','Measured local connector rehearsal, not live provider connections. No API keys or customer accounts accepted.','integration-illustration.png','Illustrated Canadian reconciliation server and five data sources'),cards,providers,el('p','Source lineage and tenant isolation verified. Duplicate upload, promotion and reconciliation checks passed. Real customer/provider authorization and actual schema validation remain required.')));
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
function staticDocuments(){
 const root=$('content'),current=data;
 root.replaceChildren(panel('Document verification',illustration('document-illustration.png','Illustrated sample document verification workstation','section-art'),el('p','Original generated scans and actual local OCR output appear side by side in the sample admin workspace. This hosted view never performs OCR or accepts document uploads.')));
 if(data.mode!=='admin'){root.append(panel('Sample document status',el('p','Original source scans and extracted fields are restricted to the admin view.')));return;}
 api('/preview/scans').then(scans=>{
  if(data!==current||view!=='ocr')return;
  const select=el('select');select.setAttribute('aria-label','Choose sample document');for(const scan of scans){const opt=el('option',phrase(scan.dataset));opt.value=scan.dataset;select.append(opt)}
  const detail=el('div',undefined,'ocr-split');const show=()=>{const scan=scans.find(x=>x.dataset===select.value);if(!scan)return;const image=illustration(scan.filename,'Original generated '+phrase(scan.dataset)+' sample scan','sample-scan');image.width=1600;image.height=1400;const fields=el('div',undefined,'preview-fields');for(const f of scan.fields)fields.append(add(el('div',undefined,'preview-field'),el('span',f.label,'muted'),el('strong',f.text||'Unavailable'),badge(f.confidence===null?'Missing evidence':f.confidence.toFixed(1)+'% OCR',f.state==='low_confidence'?'warn':'good')));detail.replaceChildren(panel('Original sample scan',image,el('p','Image SHA-256: '+scan.imageSha,'ocr-hash')),panel('Extracted fields',el('p','Recorded OCR values; not human approval.'),fields))};
  select.addEventListener('change',show);root.append(panel('Compare source and extraction',add(el('div',undefined,'controls'),select),ocrLayoutControls(detail),detail));show();
 }).catch(e=>{if(data===current&&view==='ocr')root.append(el('p','Sample preview unavailable: '+e.message,'empty'))});
}
const originalRender=render;
render=function(){
 if(view==='ocr'){staticDocuments();return;}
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
