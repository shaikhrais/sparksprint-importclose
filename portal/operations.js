'use strict';
function operationsView(mode){
 const root=el('div');
 root.load=async()=>{
  root.replaceChildren(panel('Operations and activity',el('p','Loading own-tenant sample status…')));
  try{
   const q=await api('/api/operations');if(!root.isConnected)return;
   const summary=panel('Operations and activity',el('p','Read-only local fixture monitoring. Not live provider or production availability.'),add(el('div',undefined,'grid'),metric('Onboarding',phrase(q.onboarding.state),q.onboarding.expected_sources+' expected files'),metric('Published runs',q.publication.count,q.publication.latest_as_of??'No sample publication'),metric('Approved customer reports',q.approved_reports,'Own sample tenant')));
   if(mode==='admin'&&q.health){
    const h=q.health,rows=(x)=>Object.entries(x).map(([k,v])=>[phrase(k),v]);
    summary.append(panel('Job health',add(el('div',undefined,'grid'),metric('Attention',h.requires_attention?'Review required':'No recorded warning','Local job and lease evidence only'),metric('Due reconciliation',h.due_reconciliation,h.automatic_worker?'Local automatic worker enabled':'Manual processing'),metric('Expired leases',h.expired_job_leases+h.expired_ingestion_leases,'Do not assume a running worker')),table(['Reconciliation state','Jobs'],rows(h.reconciliation_jobs)),table(['Ingestion state','Jobs'],rows(h.ingestion_jobs)),el('p','Backup status is not inferred. Use the separate local recovery runbook and a verified backup.','muted')));
   }
   const timeline=panel('Recent activity',q.activity.length?table(['Milestone','Role','Outcome','Toronto time'],q.activity.map(e=>[phrase(e.category),phrase(e.role),phrase(e.outcome),new Date(e.occurred_at).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'})])):el('p','No visible sample activity recorded.','empty'));
   root.replaceChildren(summary,timeline);
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Operations and activity',el('p','Unable to load sample status. Refresh the workspace.','empty')))}
 };
 return root;
}
