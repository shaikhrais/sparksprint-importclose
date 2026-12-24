'use strict';
// Loaded before app.js; uses shared portal helpers only when the view is rendered.
function exceptionView(mode){
 const root=el('div'),admin=mode==='admin';
 const states={open:'Open',in_review:'In review',needs_evidence:'Needs evidence',reviewed:'Reviewed',not_in_current_report:'Not in current report'};
 const changes={open:['in_review'],in_review:['needs_evidence','reviewed'],needs_evidence:['in_review'],reviewed:['in_review'],not_in_current_report:[]};
 const date=ms=>new Date(ms).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'});
 const act=(label,fn)=>{const b=button(label,()=>task(fn));b.dataset.action='true';b.disabled=busy;return b};
 function select(options,label,value){const s=el('select');s.setAttribute('aria-label',label);for(const [id,title] of options){const o=el('option',title);o.value=id;s.append(o)}s.value=value;return s}
 root.load=async()=>{
  root.replaceChildren(panel('Exception tasks',el('p','Loading sample tasks…')));
  try{
   const q=await api('/api/exceptions');if(!root.isConnected)return;
   const active=q.tasks.filter(t=>t.state!=='not_in_current_report'),pending=active.filter(t=>t.state!=='reviewed');
   const grid=add(el('div',undefined,'grid'),metric('Current candidates',active.length,'Published report'),metric('Awaiting review',pending.length,'Open, in review or needs evidence'),metric('Reviewed',active.length-pending.length,'Not confirmed recovery'));
   if(admin)grid.append(metric('Overdue',active.filter(t=>t.overdue).length,'Sample elapsed-hour targets'));
   const list=el('div',undefined,'kanban-board'),filter=select([['current','Current report'],['pending','Awaiting review'],['all','All history'],...Object.entries(states).map(([id,label])=>['state:'+id,label])],'Filter exception tasks','current');
   const render=()=>{
    list.replaceChildren();const filtered=q.tasks.filter(t=>filter.value==='all'||filter.value==='current'&&t.state!=='not_in_current_report'||filter.value==='pending'&&t.state!=='reviewed'&&t.state!=='not_in_current_report'||filter.value==='state:'+t.state);
    if(!filtered.length)list.append(el('p','No tasks in this view. Missing evidence may still need verification.','empty'));
    const lanes=new Map();for(const state of Object.keys(states)){if(filter.value.startsWith('state:')&&filter.value!=='state:'+state)continue;const lane=add(el('section',undefined,'kanban-lane'),el('h3',states[state]+' · '+filtered.filter(t=>t.state===state).length));lanes.set(state,lane);list.append(lane)}
    for(const t of filtered){
     const box=panel(t.title,add(el('div',undefined,'controls'),el('span',name(t.layer),'muted'),badge(t.severity==='high'?'High priority':'Review',t.severity==='high'?'high':'warn'),badge(states[t.state],t.state==='reviewed'?'good':'warn')));
     if(admin){
      box.append(el('p',q.reviewers[t.reviewer_id]+' · Target '+date(t.due_ms)+' ET'+(t.overdue?' · Overdue':''),'muted'));
      const controls=el('div',undefined,'controls'),payload={issue_id:t.issue_id,expected_version:t.version};
      if(t.state!=='not_in_current_report'&&!isHostedReplay()){
       const owner=select(Object.entries(q.reviewers),'Assign reviewer for '+t.title,t.reviewer_id);
       controls.append(owner,act('Assign',async()=>{await api('/api/exceptions/assign','POST',{...payload,reviewer_id:owner.value});await root.load();status('Local reviewer assignment recorded.')}));
       for(const next of changes[t.state])controls.append(act(states[next],async()=>{await api('/api/exceptions/state','POST',{...payload,state:next});await root.load();status('Review progress recorded. Candidate is not a confirmed loss or recovery.')}));
      }
      const evidence=act('View source evidence',async()=>{const f=data.reports.flatMap(r=>r.findings.map(f=>({...f,run_id:r.run_id}))).find(f=>f.issue_id===t.issue_id&&f.run_id===t.run_id);if(f){await openIssue(f);return}const r=await api('/api/evidence?run_id='+encodeURIComponent(t.run_id)+'&issue_id='+encodeURIComponent(t.issue_id));if(box.isConnected)box.append(panel('Historical evidence',...r.evidence.map(e=>el('p',phrase(e.dataset)+' · row '+e.source_row+' · revision '+e.revision))))});
      const history=act('View timeline',async()=>{const h=await api('/api/exceptions/history?issue_id='+encodeURIComponent(t.issue_id));if(!box.isConnected)return;history.disabled=true;history.dataset.disabled='true';box.append(table(['Event','Review state','Reviewer','Publication','Time (ET)'],h.events.map(e=>[phrase(e.event_kind),states[e.state],q.reviewers[e.reviewer_id],e.publication_id,date(e.created_ms)])))});
      controls.append(evidence,history);box.append(controls);
     }
     lanes.get(t.state)?.append(box);
    }
   };
   filter.addEventListener('change',render);root.replaceChildren(grid,panel('Exception management',el('p','Task status tracks review progress only. A candidate absent from a later report is not proof of financial recovery.'),filter,list));render();
   if(admin&&!isHostedReplay()){
    const reminder=act('Prepare overdue reminders',async()=>{const r=await api('/api/exceptions/reminders','POST',{});await root.load();status(r.created+' local reminder drafts prepared. No messages sent.')});
    const items=q.notifications.map(n=>[phrase(n.kind)+(n.historical?' · historical':''),q.reviewers[n.reviewer_id],q.tasks.find(t=>t.issue_id===n.issue_id)?.title??n.issue_id,date(n.created_ms),n.acknowledged?badge('Acknowledged','good'):act('Acknowledge',async()=>{await api('/api/exceptions/ack','POST',{notification_id:n.id});await root.load();status('Draft acknowledged locally. No message sent.')})]);
    root.append(panel('Local notification drafts',el('p','Fictional reviewer queues only. No email, SMS or external message is sent.'),reminder,items.length?table(['Draft','Reviewer','Candidate','Created (ET)','Local status'],items):el('p','No drafts yet.','empty')));
   }
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Exception tasks',el('p','Unable to load sample tasks. Refresh the workspace.','empty')))}
 };
 return root;
}
