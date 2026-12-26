'use strict';
const $=id=>document.getElementById(id);
let data=null,view='overview',filter='all',busy=false;
let opener=null,selectedLayer=null;
let workspaceContext=null,workspaceEpoch=0;
const hostedReplay=document.documentElement.dataset.hostedReplay==='true';
let workspaceSignals=null;
if(!hostedReplay&&typeof BroadcastChannel==='function'){try{workspaceSignals=new BroadcastChannel('importclose-synthetic-workspace');workspaceSignals.onmessage=e=>{if(e.data==='workspace-changed'&&workspaceContext){resetWorkspace();status('Workspace changed in another tab. Open your sample workspace again.');$('persona').focus()}}}catch{workspaceSignals=null}}
const announceWorkspaceChange=()=>workspaceSignals?.postMessage('workspace-changed');
function scopedAsset(path){if(hostedReplay)return path;if(!workspaceContext)throw Error('Open a sample workspace again.');return path+'&workspace_context='+encodeURIComponent(workspaceContext)}
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
const add=(p,...nodes)=>{p.append(...nodes);return p};
const badge=(s,kind='')=>el('span',s,'pill '+kind);
const button=(text,fn,kind='secondary')=>{const b=el('button',text,kind);b.type='button';b.addEventListener('click',fn);return b};
const panel=(title,...nodes)=>add(el('section',undefined,'panel'),el('h2',title),...nodes);
const labels={evaluated_available_records:'Records checked',incomplete:'Needs evidence',not_evaluated:'Not evaluated',provisional:'Provisional',reviewed_inputs:'Reviewed inputs',blocked:'Blocked',needs_evidence:'Needs evidence',reviewed:'Reviewed (sample)',reopened:'Reopened',present_metadata:'Metadata present',review_required:'Review required'};
const phrase=x=>labels[x]??String(x).replaceAll('_',' ');
const money=(minor,currency='CAD')=>{if(minor===null||minor===undefined)return 'Unavailable';const raw=BigInt(minor),abs=raw<0n?-raw:raw;return currency+' '+(raw<0n?'-':'')+(abs/100n).toLocaleString('en-CA')+'.'+String(abs%100n).padStart(2,'0')};
const num=x=>x===null||x===undefined?'Unknown':BigInt(x).toLocaleString('en-CA');
const name=x=>data?.layers.find(l=>l[0]===x)?.[1]??x;
const status=(msg='')=>{$('status').textContent=msg;$('status').classList.toggle('status-error',/^(Action failed|Workspace session expired|Evidence unavailable)/.test(msg))};
async function api(path,method='GET',payload){
 const epoch=workspaceEpoch,signIn=path==='/api/session',headers=method==='POST'?{'Content-Type':'application/json'}:{};
 if(!hostedReplay&&!signIn){if(!workspaceContext){const e=Error('Open a sample workspace again.');e.status=401;throw e}headers['X-ImportClose-Workspace']=workspaceContext}
 const r=await fetch(path,{method,headers,cache:'no-store',body:method==='POST'?JSON.stringify(payload??{}):undefined});const j=await r.json();
 if(epoch!==workspaceEpoch)throw Error('Workspace changed before the response arrived.');
 if(!r.ok){const e=Error(phrase(j.error));e.status=r.status;if(!hostedReplay&&r.status===401){resetWorkspace();status('Workspace session expired or changed. Open a sample workspace again.');$('persona').focus()}throw e}
 if(signIn&&!hostedReplay){const context=r.headers.get('X-ImportClose-Workspace');if(!context||!/^[a-f0-9]{48}$/.test(context))throw Error('Workspace context unavailable. Open workspace again.');workspaceContext=context;announceWorkspaceChange()}
 return j
}
function setBusy(v){busy=v;$('switch').disabled=v;$('persona').disabled=v;$('logout').disabled=v;$('refresh').disabled=v;$('workspace').setAttribute('aria-busy',String(v));document.querySelectorAll('[data-action]').forEach(b=>b.disabled=v||b.dataset.disabled==='true')}
async function task(fn){if(busy)return;setBusy(true);try{await fn()}catch(e){if(e.status===401){resetWorkspace();status('Workspace session expired. Open a sample workspace again.');$('persona').focus()}else status('Action failed: '+e.message)}finally{setBusy(false)}}
async function refresh(){data=await api('/api/dashboard');$('workspace').hidden=false;$('welcome').hidden=true;$('nav').hidden=false;$('jobs-nav').hidden=data.mode!=='admin';$('logout').hidden=false;$('mode').textContent=data.mode==='admin'?'Admin workspace':'Customer workspace';$('tenant').textContent=data.tenant_name;$('subtitle').textContent='Sample records · '+data.as_of;render()}
const reports=()=>data.reports??[];
const rollup=()=>reports().find(r=>r.rule_group==='cost_audit')?.outputs;
const findings=()=>reports().flatMap(r=>r.findings.map(f=>({...f,run_id:r.run_id})));
const review=f=>data.reviews.find(r=>r.run_id===f.run_id&&r.issue_id===f.issue_id)?.state??'candidate_review';
const costRows=()=>rollup()?.landed_costs??[];
function changeView(v){view=v;$('page-title').dataset.icKey=IC_VIEW[v]??'overview';if(v!=='layers')selectedLayer=null;$('page-title').textContent=$('nav').querySelector('[data-view="'+v+'"]')?.textContent??'Overview';$('page-title').textContent+=' · '+(data?.tenant_name??'Sample workspace').replace(' (fictional)','');$('page-title').tabIndex=-1;document.title=$('page-title').textContent+' | ImportClose Canada';document.querySelectorAll('[data-view]').forEach(b=>{const active=b.dataset.view===view;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});render();$('page-title').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'})}
function metric(title,value,note){return add(el('article',undefined,'metric'),el('span',title),el('strong',value),el('small',note))}
function table(headers,rows){const t=el('table'),head=el('thead'),tr=el('tr');headers.forEach(h=>{const th=el('th',h);th.scope='col';tr.append(th)});head.append(tr);t.append(head);const body=el('tbody');rows.forEach(row=>{const tr=el('tr');row.forEach(item=>{const td=el('td');td.append(item instanceof Node?item:document.createTextNode(String(item??'—')));tr.append(td)});body.append(tr)});t.append(body);const wrap=add(el('div',undefined,'table-wrap'),t);wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',headers.join(', '));return wrap}
function openLayer(id){selectedLayer=id;changeView('layers');const card=$('service-'+id);if(card){card.scrollIntoView({block:'center',behavior:'instant'});card.querySelector('h3').focus({preventScroll:true})}}
function layersList(){
 const list=el('div',undefined,'layer-list'),summary=rollup()?.layer_summary??[];
 for(const [id,label] of data.layers){const v=summary.find(x=>x.layer===id);const labelBtn=button(label,()=>openLayer(id),'');list.append(add(el('div',undefined,'layer-row'),labelBtn,badge(v?phrase(v.state):'Not evaluated',v?.state==='evaluated_available_records'?'good':'warn'),add(el('span',undefined,'count'),el('span',v?.candidate_count??'—'),el('small',' candidates'))))}
 return list;
}
function processFlow(){
 const p=data.progress,steps=[['Receive files',p.staged+' / '+p.expected+' staged',p.staged===p.expected,'Bundled CSV sources are staged before normalization.'],['Map & validate',p.promoted+' / '+p.expected+' promoted',p.promoted===p.expected,'Approved mappings promote validated source records.'],['Reconcile','10 service layers',p.reported,'Published sample checks compare recorded evidence.'],['Review',findings().length+' review candidates',p.reported,'Review candidates remain unverified until examined; report availability is not approval.']];
 const flow=el('div',undefined,'flow'),detail=el('p',undefined,'step-detail');detail.setAttribute('aria-live','polite');const buttons=[];
 const select=i=>{buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));detail.textContent=steps[i][3]};
 steps.forEach(([a,b,c],i)=>{const item=button('',()=>select(i),'step'+(c?' done':''));item.append(el('span',String(i+1),'step-number'),el('b',a),el('small',b),badge(c?(i===3?'Report available':'Complete'):'Waiting',c?'good':''));buttons.push(item);flow.append(item)});
 select(p.reported?3:p.promoted===p.expected?2:p.staged===p.expected?1:0);
 const progress=el('progress');progress.max=3;progress.value=Number(p.staged===p.expected)+Number(p.promoted===p.expected)+Number(p.reported);progress.setAttribute('aria-label','Source to report completion');
 return add(el('div',undefined,'workflow-stepper'),flow,progress,detail);
}
function issueTable(items){if(!items.length)return el('p',data.progress.reported?'No candidate findings in this view. Missing evidence may still require review.':'No reconciliation has run yet.','empty');
 const wrap=table(['Layer / candidate','Priority','Review status','Open'],items.map(f=>[add(el('div'),el('h3',f.title),el('span',f.rule_code+' · '+name(f.layer),'muted')),badge(f.severity==='high'?'High':'Review',f.severity==='high'?'high':'warn'),badge(review(f)==='candidate_review'?'Awaiting review':phrase(review(f)),review(f)==='reviewed'?'good':'warn'),button('View evidence',()=>openIssue(f))]));wrap.classList.add('candidate-table-wrap');for(const [selector,role] of [['table','table'],['thead,tbody','rowgroup'],['tr','row'],['th','columnheader'],['td','cell']])for(const n of wrap.querySelectorAll(selector))n.setAttribute('role',role);return wrap}
function workflowVisual(){const img=illustration('port-illustration.png','Illustration of a Canadian container port, warehouse and shipment documents','port-art');return add(el('div',undefined,'workflow-visual'),processFlow(),img)}
function priorityReview(){
 const items=findings().filter(f=>f.severity==='high').sort((a,b)=>(review(a)==='reviewed'?1:0)-(review(b)==='reviewed'?1:0)),list=el('div',undefined,'priority-list');
 for(const f of items.slice(0,5)){
  const b=button('View evidence',()=>openIssue(f),'evidence-link');b.setAttribute('aria-label','View evidence: '+f.title);
  list.append(add(el('article',undefined,'priority-item'),el('span',undefined,'priority-indicator'),add(el('div',undefined,'priority-description'),el('h3',f.title),add(el('div',undefined,'priority-meta'),el('span',name(f.layer)),badge(review(f)==='candidate_review'?'Awaiting review':phrase(review(f)),review(f)==='reviewed'?'good':'warn'))),b));
 }
 if(!items.length)list.append(el('p',data.progress.reported?'No high-priority findings in this report.':'Run reconciliation to see review findings.','empty'));
 const open=button('View all candidates',()=>{filter='all';changeView('issues')},'text-action');
 return add(el('section',undefined,'panel priority-panel'),add(el('div',undefined,'panel-heading'),add(el('div'),el('h2','Priority review'),el('p',items.filter(f=>review(f)!=='reviewed').length+' awaiting review · '+items.length+' high-priority candidates','muted')),open),list);
}
function overview(){
 const r=rollup(),c=costRows()[0],p=data.progress;const grid=add(el('div',undefined,'grid'),metricAction(metric('Review candidates',r?.overall_candidate_count??'—','Not confirmed losses'),'issues','Explore candidates'),metricAction(metric('Accepted units',c?num(c.accepted_qty):'—',c?.uom??'Recorded receipts'),'layers','Explore warehouse reconciliation','warehouse'),metricAction(metric('Landed cost',c?money(c.total_minor,c.currency):'—',c?phrase(c.state):'Awaiting data'),'cost','Explore cost breakdown'),metricAction(metric('Cost per accepted unit',c?money(c.unit_cost_minor,c.currency):'—','Rounded minor units'),'cost','Explore unit cost'));
 grid.classList.add('overview-metrics');
 const process=panel('Import reconciliation process',workflowVisual());process.classList.add('workflow-panel');
 const next=data.mode==='admin'?(p.staged!==p.expected?(data.controlled_intake_required?'Complete approved onboarding':'Stage sample files'):p.promoted!==p.expected?'Approve mappings':!p.reported?'Run reconciliation':'Review data workflow'):'View service layers';process.append(button(next,()=>changeView(data.mode==='admin'?(data.controlled_intake_required&&p.staged!==p.expected?'onboarding':'process'):'layers'),'primary'));
 const root=add(el('div',undefined,'overview'),add(el('div',undefined,'master-callout'),add(el('div'),el('strong','Master service dashboard'),el('p','Choose individual checks or a service combination and explore the complete document workflow.')),button('Explore all services',()=>changeView('master'),'primary')),grid,add(el('div',undefined,'dashboard-primary'),priorityReview(),costFlow(c)),process,add(el('div',undefined,'dashboard-charts'),quantityComparison(),routeJourney()),panel('Ten service layers',layersList(),button('Explore all ten services',()=>changeView('layers'),'secondary')),panel('Audit evidence',auditTable()));
 return root;
}
function auditTable(){const a=rollup()?.audit_checks??[];return a.length?table(['Shipment','Evidence','Status'],a.map(r=>[r.shipment_id,phrase(r.kind),badge(phrase(r.state),r.state==='present_metadata'?'good':'warn')])):el('p','No audit checklist yet.','empty')}
function fieldLabel(label,control){return add(el('label',label,'filter-field'),control)}
function issues(){
 const select=el('select');select.setAttribute('aria-label','Filter service layer');select.append(el('option','All layers'));select.firstChild.value='all';data.layers.forEach(([id,title])=>{const o=el('option',title);o.value=id;select.append(o)});select.value=filter;
 const search=el('input');search.type='search';search.placeholder='Search sample candidates';search.setAttribute('aria-label','Search sample candidates');search.maxLength=120;
 const sort=el('select');sort.setAttribute('aria-label','Sort candidates');for(const [key,label] of [['priority','Priority first'],['title','Candidate A–Z'],['layer','Layer A–Z']]){const o=el('option',label);o.value=key;sort.append(o)}
 const priority=el('select'),state=el('select');priority.setAttribute('aria-label','Filter candidate priority');state.setAttribute('aria-label','Filter review status');
 for(const [control,options] of [[priority,[['all','All priorities'],['high','High priority'],['other','Review']]], [state,[['all','All statuses'],['candidate_review','Awaiting review only'],['needs_evidence','Needs evidence only'],['reviewed','Reviewed only'],['reopened','Reopened only']]]])for(const [key,label] of options){const o=el('option',label);o.value=key;control.append(o)}
 const results=el('div'),count=el('p',undefined,'muted');const clear=button('Clear filters',()=>{select.value='all';search.value='';sort.value='priority';priority.value='all';state.value='all';update();search.focus()},'secondary');count.setAttribute('aria-live','polite');
 const update=()=>{filter=select.value;const term=search.value.toLowerCase();const list=findings().filter(f=>(filter==='all'||f.layer===filter)&&(priority.value==='all'||(priority.value==='high'?f.severity==='high':f.severity!=='high'))&&(state.value==='all'||review(f)===state.value)&&[f.title,f.rule_code,name(f.layer)].some(v=>String(v).toLowerCase().includes(term)));list.sort((a,b)=>sort.value==='title'?a.title.localeCompare(b.title):sort.value==='layer'?name(a.layer).localeCompare(name(b.layer)):(a.severity==='high'?0:1)-(b.severity==='high'?0:1));count.textContent=list.length+' matching review candidates';results.replaceChildren(issueTable(list))};
 select.addEventListener('change',update);search.addEventListener('input',update);sort.addEventListener('change',update);priority.addEventListener('change',update);state.addEventListener('change',update);update();
 return panel('Review queue',add(el('div',undefined,'controls grid-controls'),fieldLabel('Service layer',select),fieldLabel('Search candidates',search),fieldLabel('Sort by',sort),fieldLabel('Priority',priority),fieldLabel('Review status',state),clear),count,results);
}
function costs(){
 const rows=costRows();if(!rows.length)return panel('Landed cost',el('p','No cost reports are available.','empty'));
 return add(el('div'),...rows.map(c=>panel(c.shipment_id+' · '+c.sku,add(el('div',undefined,'grid'),metric('Cost state',phrase(c.state),'Not final valuation'),metric('Accepted units',num(c.accepted_qty),c.uom),metric('Recorded cost',money(c.total_minor,c.currency),'Policy-based estimate'),metric('Per accepted unit',money(c.unit_cost_minor,c.currency),'Rounded')),el('p',c.policy?'Policy '+c.policy.policy_id+' v'+c.policy.version+' · '+phrase(c.policy.tax_treatment)+' · '+(c.policy.approved?'Recorded approved':'Pending approval'):'No unique cost policy'),table(['Category','Source reference','Treatment','Recorded amount'],c.components.map(x=>[phrase(x.category),x.reference,badge(phrase(x.disposition)+' · '+phrase(x.review_status),x.review_status==='approved'?'good':'warn'),money(x.minor,x.currency)])),...(c.blocking_reasons.length?[add(el('div',undefined,'notice'),el('strong','Calculation blocked: '),el('span',c.blocking_reasons.map(phrase).join('; ')))]:[]),...(c.review_reasons.length?[el('p','Review: '+c.review_reasons.map(phrase).join('; '))]:[]))));
}
function process(){
 const content=add(el('div'),panel('Source-to-report workflow',processFlow(),el('p','Only the bundled, fictional CSV sources are accepted. Real file uploads and provider access are disabled.')));
 if(data.mode==='admin'){
  const controls=el('div',undefined,'controls'),date=el('input');date.type='date';date.value=data.as_of;date.id='as-of';const dateLabel=el('label','Reconciliation as of');dateLabel.htmlFor=date.id;
  const action=(label,path,payload,disabled=false)=>{const b=button(label,()=>task(async()=>{status('Processing sample records…');const result=await api(path,'POST',payload());await refresh();status(result.reused||result.duplicate?'Existing verified sample result reused.':'Sample workflow step completed.') }),'primary');b.dataset.action='true';b.dataset.disabled=String(disabled);b.disabled=disabled;return b};
  const blocked=data.controlled_intake_required&&!data.controlled_intake_ready;
  if(data.controlled_intake_required)controls.append(el('p',blocked?'Complete or renew the accepted sample onboarding before promotion or reconciliation.':'Current approved sample intake verified.','notice'),button('Open controlled onboarding',()=>changeView('onboarding'),'secondary'));
  controls.append(action('1. Stage 16 sample files','/api/stage',()=>({}),!!data.controlled_intake_required),action('2. Approve mappings & promote','/api/promote',()=>({}),blocked||data.progress.staged!==data.progress.expected),add(dateLabel,date),action('3. Run reconciliation','/api/reconcile',()=>({as_of:date.value}),blocked||data.progress.promoted!==data.progress.expected));
  content.append(panel('Admin processing controls',...(data.controlled_intake_required?[]:[sampleBatchZone(()=>controls.querySelector('button').click())]),controls,el('p','These actions are restricted to the selected fictional tenant. Repeated requests reuse existing source records.'),table(['Source dataset','Parsing','Mapping','Digest'],data.sources.map(s=>[phrase(s.dataset),badge(phrase(s.job_state),s.job_state==='succeeded'?'good':'warn'),s.batch_id?'Promoted v'+s.mapping_version:'Waiting',String(s.sha256).slice(0,12)+'…']))));
 }
 return content;
}
function render(){if(!data)return;$('page-title').dataset.icKey=IC_VIEW[view]??'overview';const root=$('content');const label=$('nav').querySelector('[data-view="'+view+'"]')?.textContent??'Overview';$('page-title').textContent=label+' · '+data.tenant_name.replace(' (fictional)','');$('page-title').tabIndex=-1;document.title=label+' | ImportClose Canada';root.replaceChildren();if(view==='overview')root.append(overview());else if(view==='master')root.append(servicePlanner());else if(view==='knowledge')root.append(knowledgeBank());else if(view==='evidence-requests'){const evidenceRoot=evidenceRequestsView(data.mode);root.append(evidenceRoot);evidenceRoot.load()}else if(view==='operations'){const operationsRoot=operationsView(data.mode);root.append(operationsRoot);operationsRoot.load()}else if(view==='onboarding'){const onboardingRoot=onboardingView(data.mode);root.append(onboardingRoot);onboardingRoot.load()}else if(view==='layers')root.append(serviceCoverage(),panel('Audit evidence',auditTable()));else if(view==='issues')root.append(issues());else if(view==='cost')root.append(costs());else if(view==='exceptions'){const exceptionRoot=exceptionView(data.mode);root.append(exceptionRoot);exceptionRoot.load()}else if(view==='exports'){const exportRoot=reviewExportView(data.mode);root.append(exportRoot);exportRoot.load()}else if(data.controlled_intake_required&&['ocr','jobs'].includes(view))root.append(panel('Controlled sample intake',el('p','OCR and scheduled processing are unavailable in this CSV-only approved fixture mode.','notice'),button('Open controlled onboarding',()=>changeView('onboarding'))));else if(view==='jobs'&&data.mode==='admin'){const jobsRoot=reconciliationJobsView();root.append(jobsRoot);jobsRoot.load()}else if(view==='ocr'){const reviewRoot=ocrReviewView(data.mode);root.append(reviewRoot);reviewRoot.load()}else root.append(process())}
async function openIssue(f){
 opener=document.activeElement;
 $('detail-title').textContent=f.title;const body=$('detail-body');body.replaceChildren(el('p',f.condition),add(el('div',undefined,'notice'),el('strong','Recommended verification: '),el('span',f.action)));
 if(f.nominal)body.append(el('p','Nominal candidate: '+money(f.nominal.minor_units,f.nominal.currency)+' · '+f.nominal.basis));
 body.append(panel('Observed values',...Object.entries(f.observed).map(([k,v])=>add(el('div',undefined,'lineitem'),el('span',phrase(k)),el('strong',v)))));
 const trace=panel('Linked source evidence',el('p','Each reference identifies the exact sample source row used by this check.','muted'));for(const e of f.evidence)trace.append(add(el('div',undefined,'evidence-row'),el('strong',phrase(e.dataset)+' · row '+e.source_row+' · revision '+e.revision),el('code',e.row_key+'\nSHA-256 '+e.source_sha256)));body.append(trace);
 if(data.mode==='admin'){
  const details=button('Load normalized source rows',async()=>{if(details.disabled)return;details.disabled=true;try{const r=await api('/api/evidence?run_id='+encodeURIComponent(f.run_id)+'&issue_id='+encodeURIComponent(f.issue_id));if(!details.isConnected)return;details.disabled=true;for(const e of r.evidence){const item=add(el('div',undefined,'evidence-row'),el('strong',phrase(e.dataset)),el('code',JSON.stringify(e.data,null,2)));for(const q of e.ocr_lineage??[]){item.append(el('strong','Reviewed scan lineage · '+q.disposition),el('code','Original SHA-256 '+q.original_sha+'\nApproval SHA-256 '+q.approval_digest+'\nImport batch '+q.batch_id),button('Open document verification',()=>{$('detail').close();changeView('ocr')}));}trace.append(item)}}catch(e){if(!details.isConnected)return;if(e.status===401){resetWorkspace();status('Workspace session expired. Open a sample workspace again.');$('persona').focus()}else{details.disabled=false;trace.append(el('p','Evidence unavailable: '+e.message))}}});
  trace.append(details);
  const reviewBox=panel('Admin sample review',el('p','Mark progress only. Candidate status and original amounts remain unchanged.'));
  for(const state of ['needs_evidence','reviewed','reopened'])reviewBox.append(button(phrase(state),()=>task(async()=>{await api('/api/review','POST',{run_id:f.run_id,issue_id:f.issue_id,state});$('detail').close();await refresh();status('Review event recorded. Candidate remains unverified.')})));
  body.append(reviewBox);
 }
 $('detail').showModal();$('close').focus();
}
function resetWorkspace(){
 workspaceContext=null;workspaceEpoch++;data=null;view='overview';filter='all';opener=null;selectedLayer=null;
 if($('detail').open)$('detail').close();
 $('detail-body').replaceChildren();$('detail-title').textContent='';
 $('workspace').hidden=true;$('nav').hidden=true;$('nav').classList.add('nav-collapsed');$('nav-toggle').setAttribute('aria-expanded','false');$('logout').hidden=true;$('welcome').hidden=false;
 $('content').replaceChildren();$('tenant').textContent='';$('page-title').textContent='';$('mode').textContent='';$('subtitle').textContent='';
}
$('switch').addEventListener('click',()=>task(async()=>{status('Opening selected sample workspace…');resetWorkspace();await api('/api/session','POST',{persona:$('persona').value});await refresh();changeView('overview');status('');$('page-title').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'})}));
$('logout').addEventListener('click',()=>task(async()=>{await api('/api/logout','POST',{});resetWorkspace();announceWorkspaceChange();status('Sample workspace closed.');$('persona').focus()}));
$('refresh').addEventListener('click',()=>task(async()=>{await refresh();status('Report refreshed.')}));
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{if(!busy){if(b.dataset.view==='issues')filter='all';if(b.dataset.view==='layers')selectedLayer=null;changeView(b.dataset.view)}}));
$('close').addEventListener('click',()=>$('detail').close());
$('detail').addEventListener('close',()=>{if(opener?.isConnected)opener.focus();else if(data)$('main').focus();opener=null;$('detail-body').replaceChildren();$('detail-title').textContent=''});

responsiveNav();

// Install once; asynchronously rendered component labels remain unchanged.
icInstall();
