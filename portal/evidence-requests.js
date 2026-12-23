'use strict';
function evidenceRequestsView(mode){
 const root=el('div');let busy=false;
 const select=(label,values)=>{const s=el('select');s.setAttribute('aria-label',label);for(const [value,text] of values){const o=el('option',text);o.value=value;s.append(o)}return s};
 const label=(text,input)=>add(el('label',text),input);
 root.load=async()=>{
  root.replaceChildren(panel('Evidence requests',el('p','Loading sample requests…')));
  try{
   const q=await api('/api/evidence-requests');if(!root.isConnected)return;
   const action=(text,path,payload,primary=false)=>button(text,async()=>{if(busy||!root.isConnected)return;busy=true;root.querySelectorAll('button').forEach(b=>b.disabled=true);try{await api('/api/evidence-requests/'+path,'POST',payload());status('Sample request updated. No external delivery.');await root.load()}catch(e){status('Request failed: '+e.message);await root.load()}finally{busy=false}},primary?'primary':'secondary');
   const intro=panel('Evidence requests',el('p','Structured sample correspondence only. Responses never replace source records, confirm actual liability or change a published finding.'));
   if(mode==='admin'&&q.candidates.some(c=>c.datasets.length)){
    const choices=q.candidates.filter(c=>c.datasets.length),candidate=select('Candidate discrepancy',choices.map(c=>[c.issue_id,c.title])),dataset=select('Referenced dataset',[]),kind=select('Request type',[['confirm_record','Confirm sample record'],['explain_discrepancy','Explain sample discrepancy']]);
    const sync=()=>{const c=choices.find(c=>c.issue_id===candidate.value);dataset.replaceChildren(...c.datasets.map(d=>{const o=el('option',phrase(d));o.value=d;return o}))};candidate.addEventListener('change',sync);sync();
    intro.append(add(el('div',undefined,'controls'),label('Candidate',candidate),label('Dataset',dataset),label('Request',kind),action('Create sample request','create',()=>({issue_id:candidate.value,expected_version:choices.find(c=>c.issue_id===candidate.value).version,dataset:dataset.value,kind:kind.value}),true)));
   }
   const cards=q.requests.map(r=>{
    const controls=el('div',undefined,'controls'),key={id:r.id,expected_version:r.version};
    if(mode==='customer'&&r.current&&r.state==='requested'){const reply=select('Structured response',[['matches_sample','Matches sample'],['correction_needed','Correction needed'],['unavailable','Unavailable']]);controls.append(label('Response',reply),action('Submit sample reply','respond',()=>({...key,response:reply.value}),true))}
    if(mode==='admin'&&r.current&&r.state==='responded')controls.append(action('Close request','close',()=>key,true));
    if(mode==='admin'&&['requested','responded'].includes(r.state))controls.append(action('Cancel request','cancel',()=>key));
    return panel(r.title,add(el('div',undefined,'controls'),badge(phrase(r.state)),badge(r.current?'Current candidate':'Historical / stale',r.current?'':'warn')),el('p',phrase(r.dataset)+' · '+phrase(r.kind)),controls,table(['Version','State','Role','Response'],r.history.map(h=>[h.version,phrase(h.state),phrase(h.role),h.response?phrase(h.response):'—'])));
   });
   root.replaceChildren(intro,...(cards.length?cards:[panel('Request history',el('p','No sample evidence requests recorded.','empty'))]));
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Evidence requests',el('p','Unable to load requests. Refresh the workspace.','empty')))}
 };
 return root;
}
