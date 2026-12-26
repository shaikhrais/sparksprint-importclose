'use strict';
// Explicit release: customer sees only immutable approved sample exports in this view.
function reviewExportView(mode){
 const root=el('div'),admin=mode==='admin';
 const action=(label,fn,kind='secondary')=>{const b=button(label,()=>task(fn),kind);b.dataset.action='true';b.disabled=busy;return b};
 function showSnapshot(s){
  const box=el('div'),summary=s.summary;
  box.append(add(el('div',undefined,'grid'),metric('Candidates',summary.candidate_count,'Not confirmed errors'),metric('High priority',summary.high_priority,'Candidate findings'),metric('Reviewed',summary.reviewed,'Progress only'),metric('Awaiting review',summary.awaiting_review,'Open or needs evidence')));
  box.append(el('p',s.notice,'notice'));
  box.append(panel('Ten service layers',table(['Service layer','Coverage','Records','Candidates','Coverage notes'],s.layers.map(l=>[l.label,phrase(l.state),l.records,l.candidate_count,l.note]))));
  const candidates=panel('Candidate verification');
  if(!s.findings.length)candidates.append(el('p','No candidates in this snapshot. Missing evidence may still need review.','empty'));
  for(const f of s.findings){
   const trace=el('div');trace.hidden=true;
   trace.append(table(['Dataset','Row','Revision','Source SHA-256'],f.evidence.map(e=>[phrase(e.dataset),e.source_row,e.revision,el('code',e.source_sha256)])));
   const toggle=button('Show evidence references',()=>{trace.hidden=!trace.hidden;toggle.textContent=trace.hidden?'Show evidence references':'Hide evidence references'});
   const card=panel(f.title,add(el('div',undefined,'controls'),badge(phrase(f.severity)),badge(phrase(f.review_state),f.review_state==='reviewed'?'good':'warn')),el('p',f.rule_code+' · '+name(f.layer)),el('p',f.condition),add(el('p'),el('strong','Recommended verification: '),el('span',f.recommended_action)));
   if(f.nominal)card.append(el('p','Nominal candidate: '+money(f.nominal.minor_units,f.nominal.currency)+' · '+f.nominal.basis));
   card.append(el('code',f.issue_id),toggle,trace);candidates.append(card);
  }
  box.append(candidates);
  box.append(panel('Landed cost estimates',table(['Shipment / SKU','State','Accepted quantity','Recorded cost','Unit cost','Review/block reasons'],s.landed_costs.map(c=>[c.shipment_id+' / '+c.sku,phrase(c.state),(c.accepted_qty??'Unknown')+' '+c.uom,money(c.total_minor,c.currency),money(c.unit_cost_minor,c.currency),[...c.blocking_reasons,...c.review_reasons].map(phrase).join(', ')||'None recorded']))));
  box.append(panel('Evidence manifest',el('p',s.sources.length+' source digest entries. The evidence JSON contains normalized row references and revisions, not original records.'),table(['Dataset','Records','SHA-256'],s.sources.map(x=>[phrase(x.dataset),x.record_count,el('code',x.source_sha256)]))));
  box.append(panel('Run provenance',table(['Rule group','Version','Input snapshot SHA-256'],s.runs.map(r=>[phrase(r.rule_group),r.rule_version,el('code',r.snapshot_sha256)]))));
  return box;
 }
 const formatDate=ms=>new Date(ms).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'});
 function download(id,format,label){
  const a=el('a',label,'secondary export-download');a.href=scopedAsset('/api/review-exports/download?id='+encodeURIComponent(id)+'&format='+format);a.download='';return a;
 }
 root.load=async()=>{
  root.replaceChildren(panel('Review reports',el('p','Loading approved sample reports…')));
  try{
   const q=await api('/api/review-exports');if(!root.isConnected)return;
   const detail=el('div'),intro=panel('Review reports',el('p','Approved customer-facing snapshots. The review status and evidence are frozen at release. Earlier releases stay accessible. Confirmation means receipt, not agreement with findings.'));
   root.replaceChildren(intro);
   if(admin){
    const p=await api('/api/review-exports/preview');if(!root.isConnected)return;
    const preview=panel('Prepare customer release',el('p','Approving a release authorizes this redacted sample snapshot for customer download, not the underlying findings. No report is emailed.'));
    if(!p.ready)preview.append(el('p','Run and publish the sample reconciliation before preparing a report.','empty'));
    else{
     preview.append(el('p','Publication '+p.snapshot.publication_id+' · As of '+p.snapshot.as_of),el('p',p.snapshot.summary.candidate_count+' candidates · '+p.snapshot.summary.awaiting_review+' awaiting review.'),add(el('p'),el('strong','Evidence JSON SHA-256: '),el('code',p.snapshot_sha256)));
     const toggle=button('Inspect exact customer preview',()=>{previewDetail.hidden=!previewDetail.hidden;toggle.textContent=previewDetail.hidden?'Inspect exact customer preview':'Hide preview'});
     const previewDetail=showSnapshot(p.snapshot);previewDetail.hidden=true;
     const release=action(p.released_id?'Already released as #'+p.released_id:'Approve release for customer',async()=>{const r=await api('/api/review-exports/release','POST',{publication_id:p.snapshot.publication_id,approval_sha256:p.approval_sha256});await root.load();status('Sample release #'+r.id+' approved locally. No messages sent.');},'primary');
     if(p.released_id||data?.controlled_intake_required&&!data.controlled_intake_ready){release.disabled=true;release.dataset.disabled='true';if(!p.released_id)preview.append(el('p','Renew approved controlled sample intake before release.','notice'))}
     preview.append(add(el('div',undefined,'controls'),toggle,release),previewDetail);
    }
    root.append(preview);
   }
   const releases=panel('Released reports');
   if(!q.exports.length)releases.append(el('p','No approved sample releases yet.','empty'));
   for(const r of q.exports){
    const controls=add(el('div',undefined,'controls'),action('View release #'+r.id,async()=>{
     const item=await api('/api/review-exports/item?id='+encodeURIComponent(r.id));if(!root.isConnected)return;detail.replaceChildren(panel('Release #'+item.id+' · '+item.as_of,el('p',item.current?'Matches current review snapshot.':'Historical release. A newer report or review status may exist.'),add(el('p'),el('strong','Evidence JSON SHA-256: '),el('code',item.snapshot_sha256)),showSnapshot(item.snapshot)));
    }),download(r.id,'html','Print-ready HTML'),download(r.id,'json','Evidence JSON'),download(r.id,'zip','Evidence package ZIP'));
    if(!admin&&!r.acknowledged)controls.append(action('Acknowledge receipt',async()=>{await api('/api/review-exports/ack','POST',{export_id:r.id,snapshot_sha256:r.snapshot_sha256});await root.load();status('Receipt acknowledged. No findings or amounts approved.')}));
    const card=add(el('article',undefined,'panel'),el('h3','Release #'+r.id+' · Publication '+r.publication_id),el('p','As of '+r.as_of+' · Released '+formatDate(r.created_ms)+' ET'),add(el('div',undefined,'controls'),badge(r.current?'Current snapshot':'Historical snapshot',r.current?'good':''),badge(r.acknowledged?'Receipt acknowledged':'Receipt pending',r.acknowledged?'good':'warn')),el('p',r.summary.candidate_count+' candidates · '+r.summary.reviewed+' reviewed'),controls);
    releases.append(card);
   }
   root.append(releases,detail);
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Review reports',el('p','Unable to load review reports. Refresh the workspace.','empty')))}
 };
 return root;
}
