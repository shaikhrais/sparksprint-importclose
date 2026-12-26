'use strict';
function reconciliationJobsView(){
 const root=el('div'),date=ms=>ms===null||ms===undefined?'—':new Date(ms).toLocaleString('en-CA',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Toronto'})+' ET';
 const action=(label,fn,kind='secondary')=>{const b=button(label,()=>task(fn),kind);b.dataset.action='true';b.disabled=busy;return b};
 const select=(options,label)=>{const s=el('select');s.setAttribute('aria-label',label);for(const [id,title] of options){const o=el('option',title);o.value=id;s.append(o)}return s};
 const modes=[['dry_run','Dry run (no report publication)'],['publish_sample','Publish sample report']];
 const label=(name,node)=>add(el('label',undefined,'job-field'),el('span',name),node);
 root.load=async(beforeId=null)=>{
  root.replaceChildren(panel('Reconciliation jobs',el('p','Loading local queue…')));
  try{
   const q=await api(beforeId===null?'/api/jobs':'/api/jobs/older?before_id='+encodeURIComponent(beforeId));if(!root.isConnected)return;
   const runMode=select(modes,'Job mode'),asOf=el('input');asOf.type='date';asOf.value=data.as_of;asOf.setAttribute('aria-label','Reconciliation date');
   const delay=select([['0','Now'],['5','In 5 minutes'],['60','In 1 hour'],['1440','In 24 hours']],'Job delay');
   const enqueue=action('Queue reconciliation',async()=>{const current=await api('/api/jobs');await api('/api/jobs/enqueue','POST',{request_id:crypto.randomUUID(),mode:runMode.value,as_of:asOf.value,due_ms:current.server_ms+Number(delay.value)*60000});await root.load();status('Sample job queued. No external records changed.')},'primary');
   const controlled=!!data.controlled_intake_required;
   if(controlled&&(!data.controlled_intake_ready||data.progress.promoted!==data.progress.expected)){enqueue.disabled=true;enqueue.dataset.disabled='true'}
   const tick=action('Process one due job',async()=>{const r=await api('/api/jobs/tick','POST',{});await refresh();status(r.processed?'Job #'+r.processed.id+' '+phrase(r.processed.state)+'.':r.materialized_job_id?'Scheduled job queued.':'No due job available.')});
   const s=q.schedule,sMode=select(modes,'Scheduled mode');sMode.value=s.mode;
   const interval=select([['60','Every 60 elapsed minutes'],['1440','Every 24 elapsed hours']],'Schedule interval');interval.value=String(s.interval_minutes);
   const start=select([['0','Start now'],['60','Start in 1 hour'],['1440','Start in 24 hours']],'First scheduled run');
   const configure=enabled=>async()=>{const current=await api('/api/jobs');await api('/api/jobs/schedule','POST',{expected_version:s.version,enabled,mode:sMode.value,interval_minutes:Number(interval.value),first_due_ms:enabled?current.server_ms+Number(start.value)*60000:current.server_ms});await root.load();status(enabled?'Local schedule saved.':'Future schedule paused; already queued jobs remain.')};
   const active=el('div'),finished=el('div');
   for(const j of q.jobs){
    const controls=el('div',undefined,'controls');
    if(['queued','retry_wait'].includes(j.state))controls.append(action('Cancel job',async()=>{await api('/api/jobs/cancel','POST',{job_id:j.id,expected_version:j.version});await root.load();status('Queued sample job cancelled.')}));
    if(j.state==='retry_wait')controls.append(action('Retry now',async()=>{await api('/api/jobs/retry','POST',{job_id:j.id,expected_version:j.version});await root.load();status('Retry is due; process the queue or wait for enabled worker.')}));
    const box=panel('Job #'+j.id+' · '+j.as_of,add(el('div',undefined,'controls'),badge(j.mode==='dry_run'?'Dry run':'Sample publication'),badge(phrase(j.state),j.state==='succeeded'?'good':j.state==='failed'?'warn':'')),el('p','Attempt '+j.attempt+' / '+j.max_attempts+' · Due '+date(j.due_ms)));
    if(j.available_ms!==null)box.append(el('p','Available '+date(j.available_ms)));
    if(j.lease_until_ms!==null)box.append(el('p','Lease expires '+date(j.lease_until_ms)));
    if(j.error_code)box.append(el('p','Result: '+phrase(j.error_code),'muted'));
    if(j.candidate_count!==null)box.append(el('p',j.candidate_count+' candidate findings · '+(j.publication_id===null?'No report or exception writes retained':'Publication '+j.publication_id)));
    if(j.scope_version!==undefined)box.append(el('p','Approved scope revision '+j.scope_version+' · Expires '+date(j.scope_expires_ms)),el('p','Scope fingerprint: '+j.scope_fingerprint,'muted'));
    if(j.schedule_version!==null)box.append(el('p','Schedule version '+j.schedule_version+' · '+j.skipped_slots+' missed slots coalesced'));
    const history=action('View attempts',async()=>{const h=await api('/api/jobs/history?id='+encodeURIComponent(j.id));if(box.isConnected){history.disabled=true;history.dataset.disabled='true';box.append(table(['Version','State','Attempt','Recorded (ET)','Error'],h.events.map(e=>[e.version,phrase(e.state),e.attempt,date(e.created_ms),e.error_code?phrase(e.error_code):'—'])))}});
    controls.append(history);box.append(controls);(['queued','running','retry_wait'].includes(j.state)?active:finished).append(box);
   }
   const sc=panel('Recurring local schedule',el('p',s.enabled?'Enabled · First slot '+date(s.first_due_ms)+' · Version '+s.version:'Paused / not configured.'),el('p','Scheduled occurrences use their Toronto calendar date. Missed slots coalesce into the latest due slot. Customer releases always require separate approval.'),add(el('div',undefined,'controls'),label('Mode',sMode),label('Interval',interval),label('First run',start),action(s.enabled?'Replace schedule':'Enable schedule',configure(true),'primary'),...(s.enabled?[action('Pause schedule',configure(false))]:[])));
   root.replaceChildren(panel('Reconciliation jobs',el('p',controlled?'Manual processing only. Each job is bound to its approved intake; revocation or expiry prevents execution. Recurring scheduling remains disabled.':q.automatic_worker?'Local worker running while this server is open.':'Automatic worker off. Use Process one due job or start the persistent local server with scheduler enabled.'),add(el('div',undefined,'grid'),metric('Pending jobs',q.pending,'Own sample tenant'),metric('Schedule',s.enabled?'Enabled':'Paused','Local only')),add(el('div',undefined,'controls'),tick)),panel('Queue one-time job',el('p','Only already-promoted synthetic data is eligible. Input revisions are pinned when queued.'),add(el('div',undefined,'controls'),label('Mode',runMode),label('As of',asOf),label('Run',delay),enqueue)),...(controlled?[panel('Controlled scheduling',el('p','Only one-time approved fixture jobs are allowed. No recurring schedule or automatic worker.','notice'))]:[sc]),panel('Active jobs',el('p','All unfinished jobs remain visible, including older scheduled jobs.'),active.childElementCount?active:el('p','No unfinished jobs.','empty')),panel('Recent finished jobs',el('p',beforeId===null?'Latest finished jobs within the 50-job view. Browse older records without hiding active work.':'Older finished jobs before ID '+beforeId+'. Return to newest for newly completed jobs.'),add(el('div',undefined,'controls'),...(beforeId!==null?[action('Latest finished jobs',()=>root.load())]:[]),...(q.older_finished_before_id!=null?[action('Older finished jobs',()=>root.load(q.older_finished_before_id))]:[])),finished.childElementCount?finished:el('p','No finished jobs.','empty')));
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Reconciliation jobs',el('p','Unable to load the local job queue. Refresh the workspace.','empty')))}
 };
 return root;
}
