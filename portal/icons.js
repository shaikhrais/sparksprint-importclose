'use strict';
// Original ImportClose pictograms: 24-unit grid, round joins, no fonts or networks.
// Only fixed, trusted geometry is interpolated. Icons are decorative; text remains the accessible name.
const IC_GLYPHS=Object.freeze({
 overview:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/>',
 master:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 9v12m5-8h3m-3 4h3"/><circle cx="6" cy="6" r=".6" fill="currentColor"/>',
 knowledge:'<path d="M12 6C9 3 5 3 3 4v15c3-1 6 0 9 2 3-2 6-3 9-2V4c-3-1-6-1-9 2Zm0 0v15M6 8l3 1m-3 3 3 1m6-4 3-1m-3 5 3-1"/>',
 suppliers:'<path d="M3 20v-7l4-4 5 3 5-3 4 4v7M3 20h18M8 13v3m4-2v3m4-4v3"/><path d="m7 6 2 2 4-5"/><circle cx="18" cy="5" r="2"/>',
 purchase:'<path d="M4 4h13l3 3v14H4zM17 4v4h3M7 11h7m-7 4h4m2 2 2 2 4-4"/>',
 documents:'<path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8m-8 3h5"/><circle cx="17" cy="17" r="4" fill="var(--ic-paper, white)" stroke="currentColor"/><path d="m15.5 17 1 1 2-2"/>',
 logistics:'<path d="M2 6h13v11H2zM15 10h4l3 4v3h-7M6 10h5"/><circle cx="6" cy="18" r="2.5" fill="var(--ic-paper, white)"/><circle cx="18" cy="18" r="2.5" fill="var(--ic-paper, white)"/>',
 customs:'<path d="M12 3 21 7v3H3V7l9-4ZM5 10v8m7-8v8m7-8v8M3 21h18M8 18h8"/><path d="m10 7 2-1 2 1"/>',
 warehouse:'<path d="m2 10 10-7 10 7v11H2zM6 21v-9h12v9M6 15h12m-12 3h12M10 12v9"/>',
 quality:'<path d="m12 2 9 4v6c0 5-4 8-9 10-5-2-9-5-9-10V6z"/><path d="m7 12 3 3 7-7"/>',
 finance:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 14h4m-4 3h7"/><circle cx="17" cy="15" r="2"/>',
 cost:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M7 6h10v4H7zM8 13h1m3 0h1m3 0h1M8 17h1m3 0h1m3 0h1"/>',
 audit:'<path d="M4 5h6l2 2h8v14H4zM7 5V3h10v4M8 12h3m-3 4h3m3-1 2 2 3-4"/>',
 issues:'<path d="M12 3 2 20h20L12 3ZM12 9v5m0 3v.1"/>',
 exceptions:'<path d="M7 4h10a2 2 0 0 1 2 2v14H5V6a2 2 0 0 1 2-2ZM9 3h6v4H9zM8 12h4m-4 4h4m4-4v4m-2-2h4"/>',
 exports:'<path d="M4 3h11l5 5v13H4zM15 3v5h5M8 12h4m-4 4h4m2-2h7m-3-3 3 3-3 3"/>',
 process:'<rect x="2" y="4" width="7" height="6" rx="1.5"/><rect x="15" y="14" width="7" height="6" rx="1.5"/><path d="M9 7h7a3 3 0 0 1 3 3v4m-4 3H8a3 3 0 0 1-3-3v-4"/><path d="m13 5 2 2-2 2m-2 6-2 2 2 2"/>',
 evidence:'<path d="M4 3h12l4 4v14H4zM16 3v5h4M7 11h6m-6 4h3"/><circle cx="16" cy="16" r="3"/><path d="m18 18 3 3"/>',
 onboarding:'<circle cx="9" cy="7" r="3.5"/><path d="M2 20v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2H2m17-9v6m-3-3h6"/>',
 operations:'<path d="M2 12h5l3-7 4 14 3-7h5"/><circle cx="12" cy="12" r="10" opacity=".65"/>',
 jobs:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4m10-4v4M3 9h18m-9 3v4l3 2"/>',
 blog:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h10M7 11h7m-7 4h3m-3 3h10"/><path d="m15 15 4-4 2 2-4 4-3 1z"/>',
 secure:'<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/><circle cx="12" cy="14.5" r="1"/>',
 import:'<path d="M3 11v10h18V11M12 2v14m-5-5 5 5 5-5M3 11h4m10 0h4"/>',
 export:'<path d="M3 11v10h18V11M12 16V2m-5 5 5-5 5 5M3 11h4m10 0h4"/>',
 layers:'<path d="m12 3 10 5-10 5L2 8zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
 report:'<path d="M5 3h10l4 4v14H5zM15 3v5h4M8 18v-4m4 4V9m4 9v-6"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="m7.5 12 3 3 6-6"/>',
 refresh:'<path d="M20 8A9 9 0 0 0 4 7L2 11m0-6v6h6m-4 5a9 9 0 0 0 16 1l2-4m0 6v-6h-6"/>',
 search:'<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 6 6"/>',
 filter:'<path d="M3 4h18l-7 8v7l-4 2v-9z"/>',
 clear:'<path d="m4 13 10-10 7 7-10 10H8zm5-5 7 7M11 20h10"/>',
 close:'<circle cx="12" cy="12" r="9"/><path d="m8 8 8 8m0-8-8 8"/>',
 open:'<path d="M5 4h9v16H5zM14 4l5 3v10l-5 3m-6-8h10m-3-3 3 3-3 3"/>',
 arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
 back:'<path d="M20 12H5m6-6-6 6 6 6"/>',
 source:'<path d="M10 4H4v16h16v-6M13 4h7v7m0-7L10 14"/>',
 download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
 upload:'<path d="M12 17V3m-5 5 5-5 5 5M4 17v4h16v-4"/>',
 time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h2m3 0h2m3 0h1m-11 4h2m3 0h2"/>',
 compare:'<path d="M3 5h7v14H3zM14 5h7v14h-7zM7 9h1m-1 4h1m8-4h2m-2 4h2"/>',
 box:'<path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9m-4-16 9 5"/>',
 chart:'<path d="M3 3v18h18M7 17v-5m5 5V7m5 10v-8"/><path d="m6 8 5-4 4 2 5-3" opacity=".65"/>',
 settings:'<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="8" cy="5" r="2" fill="var(--ic-paper, white)"/><circle cx="15" cy="12" r="2" fill="var(--ic-paper, white)"/><circle cx="10" cy="19" r="2" fill="var(--ic-paper, white)"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3v.2"/>',
 message:'<path d="M3 4h18v13h-9l-5 4v-4H3zM7 8h10M7 12h7"/>',
 history:'<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 3"/>',
 demo:'<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M9 21h6m-3-3v3m-2-13 5 3-5 3z"/>',
 home:'<path d="m2 11 10-8 10 8M5 10v11h14V10m-11 11v-7h8v7"/>',
 sort:'<path d="M8 4v16m-4-4 4 4 4-4m4 4V4m-4 4 4-4 4 4"/>',
 menu:'<path d="M3 6h18M3 12h18M3 18h18"/>'
});
const IC_VIEW=Object.freeze({overview:'overview',master:'master',knowledge:'knowledge',issues:'issues',exceptions:'exceptions',exports:'exports',layers:'layers',cost:'cost',ocr:'documents',process:'process','evidence-requests':'evidence',onboarding:'onboarding',operations:'operations',jobs:'jobs',integrations:'settings'});
const IC_ROUTES=Object.freeze({'/':'home','/complete-process/':'process','/procedures/':'process','/document-register/':'knowledge','/client-data-checklist/':'purchase','/import-procedure/':'import','/export-procedure/':'export','/monthly-reconciliation/':'finance','/secure-sharing/':'secure','/blog/':'blog','/blog/which-documents-should-an-importer-share/':'evidence','/blog/why-shipment-quantities-do-not-match/':'compare',...Object.fromEntries(['suppliers','purchase','documents','logistics','customs','warehouse','quality','finance','cost','audit'].map(k=>['/'+k+'/',k]))});
const IC_SERVICE=Object.freeze({'supplier management':'suppliers','purchase order reconciliation':'purchase','document verification':'documents','logistics control':'logistics','customs evidence support':'customs','warehouse reconciliation':'warehouse','quality control evidence':'quality','financial reconciliation':'finance','landed cost':'cost','audit evidence management':'audit'});
function icName(text='',href=''){
 if(Object.hasOwn(IC_ROUTES,href))return IC_ROUTES[href];
 if(href.includes('importclose-staging.pages.dev'))return 'demo';
 if(/^https?:/.test(href))return 'source';
 const t=String(text).trim().toLowerCase();
 if(Object.hasOwn(IC_SERVICE,t))return IC_SERVICE[t];
 const patterns=[
  ['refresh',/refresh|reload|reset filters|reset master|retry/],['clear',/clear |remove |discard /],['back',/^back |previous/],['close',/^close|cancel|dismiss/],['download',/download|save report/],['upload',/upload|stage .*files|receive files|intake/],['search',/search|find /],['filter',/filter|availability/],['sort',/sort/],['secure',/secure|privacy|password|permission|authoriz|access control/],['check',/approve|confirm|complete|reviewed|verified|acknowledg|accept scope/],['issues',/high.priority|warning|blocked|candidate|unresolved|mismatch|shortage|difference/],['evidence',/evidence request|view evidence|proof|missing evidence|source rows|field layout|linked source/],['suppliers',/supplier|vendor/],['purchase',/purchase|sales order|packing list|client data checklist/],['customs',/customs|carm|cbsa|bsf\d|tariff|declaration|origin|permit|annex/],['warehouse',/warehouse|receipt|accepted units|received|inventory/],['quality',/inspection|quality|damage|nonconformance/],['logistics',/logistics|freight|shipment journey|transport|carrier|delivery|in transit|bill of lading|air waybill|shipped/],['cost',/landed cost|cost per|calculator|policy|labour|recorded cost/],['finance',/financial|finance|payment|statement|ledger|accounting|broker invoice|monthly close/],['audit',/audit|trace|lineage|digest|checksum/],['documents',/document|invoice|scan|ocr|extract|field|file|record/],['knowledge',/knowledge|library|register|code group|reference/],['onboarding',/onboard|customer|workspace/],['jobs',/job|queue run|schedule/],['operations',/activity|operat|event|status/],['exceptions',/exception|task|review queue/],['exports',/report|publication|export report/],['import',/import into|import procedure|inbound/],['export',/export from|export procedure|outbound/],['compare',/comparison|compare|matching|match/],['time',/time|minutes|baseline|duration/],['calendar',/date|period/],['chart',/flow|chart|breakdown|quantity|measure/],['process',/workflow|process|reconcil|promote|mapping/],['layers',/services|service layer|combination|bundle/],['demo',/demo|sample rehearsal/],['blog',/blog|article|insight/],['source',/official|source|reference/],['history',/history|reopen/],['menu',/^menu$/],['settings',/settings|scope|control/],['message',/respond|message|contact/],['help',/why|how|what/],['open',/^open|^view|^see/]
 ];
 return patterns.find(([,re])=>re.test(t))?.[0]??'info';
}
function icMarkup(key){
 const k=Object.hasOwn(IC_GLYPHS,key)?key:'info';
 return '<svg class="ic-icon ic-'+k+'" data-icon="'+k+'" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">'+IC_GLYPHS[k]+'</svg>';
}
// Dynamic portal: preserve all existing names, text, focus, event listeners and control states.
function icDecorate(root){
 if(!root?.querySelectorAll)return;
 const selector='h1,h2,h3,h4,summary,button,a[href]:not(.skip-link),.metric > span,.pill,.planner-service strong,.planner-preset strong,.service-group strong,.step b,.kb-tag,.kb-highlights > strong,.master-callout strong,.nav-section,.side-note strong,.filter-field,.mode-label';
 const attach=n=>{
  if(n.namespaceURI!=='http://www.w3.org/1999/xhtml')return;
  if(n.matches('button')&&(n.id==='nav-toggle'||n.matches('.step,.planner-preset,.service-group,.flow-choice')||n.querySelector('img,svg:not(.ic-icon)')))return;
  if(n.matches('summary')&&n.querySelector('strong'))return;
  if(n.matches('a')&&n.querySelector('img,svg:not(.ic-icon)'))return;
  if(n.matches('.filter-field')){
   if(n.firstElementChild?.classList.contains('ic-field-title'))return;
   if(n.firstChild?.nodeType!==3)return;
   const text=n.firstChild.textContent;const span=document.createElement('span');span.className='ic-field-title';span.textContent=text;n.replaceChild(span,n.firstChild);span.insertAdjacentHTML('afterbegin',icMarkup(icName(text)));return;
  }
  const label=n.matches('.filter-field')?n.firstChild.textContent:n.textContent.trim();
  if(!label)return;
  let key=n.dataset.icKey??(n.dataset.view?IC_VIEW[n.dataset.view]??icName(label):IC_SERVICE[label.toLowerCase()]??icName(label,n.getAttribute('href')??''));
  if(n.matches('.pill,.kb-tag'))key=n.classList.contains('good')?'check':n.classList.contains('high')?'issues':n.classList.contains('warn')?'time':label.toLowerCase()==='legacy'?'history':label.toLowerCase()==='current'?'check':'info';
  const existing=n.querySelector(':scope > svg.ic-icon');
  if(existing?.dataset.icon===key)return;
  if(existing)existing.remove();
  n.insertAdjacentHTML('afterbegin',icMarkup(key));
 };
 if(root.matches?.(selector))attach(root);
 root.querySelectorAll(selector).forEach(attach);
}
function icInstall(){
 icDecorate(document);
 const observer=new MutationObserver(events=>{
  const changed=new Set();
  for(const event of events){
   // Ignore our own pictogram insertion. Revisit text replacements and async render output.
   if(event.target.closest?.('.ic-icon'))continue;
   if(event.type==='characterData'){changed.add(event.target.parentElement);continue}
   if([...event.addedNodes,...event.removedNodes].every(n=>n.nodeType===1&&n.matches?.('.ic-icon')))continue;
   if(event.target.nodeType===1)changed.add(event.target);
   for(const node of event.addedNodes)if(node.nodeType===1&&!node.matches('.ic-icon'))changed.add(node);
  }
  for(const item of changed)if(item?.isConnected)icDecorate(item);
 });
 observer.observe(document.body,{childList:true,subtree:true,characterData:true});
}
