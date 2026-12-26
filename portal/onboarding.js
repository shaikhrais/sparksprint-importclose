'use strict';
// Local synthetic customer consent and exact source acceptance.
function onboardingView(mode){
 const root=el('div');let inFlight=false;
 const format=ms=>ms===null?'Not proposed':new Date(ms).toLocaleString('en-CA',{timeZone:'America/Toronto',dateStyle:'medium',timeStyle:'short'});
 root.load=async()=>{
  root.replaceChildren(panel('Customer onboarding',el('p','Loading sample source requirements…')));
  try{
   const q=await api('/api/onboarding');if(!root.isConnected)return;
   const controls=el('div',undefined,'controls');
   const current={expected_version:q.version,scope_sha256:q.scope_sha256};
   const action=(label,path,payload,primary=false)=>{
    const b=button(label,async()=>{
     if(inFlight||!root.isConnected)return;inFlight=true;controls.querySelectorAll('button').forEach(x=>x.disabled=true);
     try{await api('/api/onboarding/'+path,'POST',payload);if(data?.controlled_intake_required)await refresh();else await root.load();status('Sample onboarding updated. No real consent or external data transfer.')}
     catch(e){status('Onboarding action failed: '+e.message);await root.load()}
     finally{inFlight=false}
    },primary?'primary':'secondary');controls.append(b);
   };
   if(mode==='admin'){
    if(['not_started','revoked','expired'].includes(q.state))action('Propose seven-day sample scope','propose',{expected_version:q.version},true);
    if(q.state==='authorized')action('Accept verified sample scope','accept',{...current,confirm:true},true);
    if(q.intake_ready)action('Stage and verify approved sample files','intake',current,true);
   }else{
    if(q.state==='proposed')action('Authorize listed sample files','authorize',{...current,confirm:true},true);
    if(['proposed','authorized','accepted','intake_verified','expired'].includes(q.state))action('Revoke sample scope','revoke',current);
   }
   const message={not_started:'Awaiting an admin proposal.',proposed:'Awaiting explicit sample customer authorization.',authorized:'Customer authorized the listed sample scope. Awaiting admin source acceptance.',accepted:'Sample scope accepted. Admin may verify the listed bundled CSVs.',intake_verified:'Exact bundled sample files staged and verified.',revoked:'Sample scope revoked. No further controlled intake permitted.',expired:'Sample scope expired. A new proposal and authorization are required.'};
   root.replaceChildren(
    panel('Controlled sample onboarding',el('p','Fictional tenant · read-only reconciliation · bundled CSV files only. This is not a real customer consent, upload or deployment portal.'),add(el('div',undefined,'grid'),metric('Status',phrase(q.state),message[q.state]),metric('Required files',q.source_count,q.expected_rows+' expected rows'),metric('Scope expiry (ET)',format(q.expires_ms),'Seven-day sample scope')),el('p',q.scope_sha256?'Scope SHA-256: '+q.scope_sha256:'No sample scope has been proposed.','muted'),...(q.intake_blocked_by_ocr?[el('p','Previously imported OCR documents are outside this CSV-only scope. Controlled intake is blocked.','muted')]:[]),controls),
    panel('Required source files',el('p','Only these generated files and exact columns are accepted. No file picker, credentials or customer records.'),table(['Dataset','Purpose','File / rows','Required fields','SHA-256'],q.source_requirements.map(r=>[phrase(r.dataset),r.purpose,r.filename+' · '+r.row_count,r.fields.join(', '),el('code',r.sha256)]))),
    panel('Consent and intake history',q.history.length?table(['Version','State','Role','Recorded (ET)','Verified receipt'],q.history.map(e=>[e.version,phrase(e.state),phrase(e.role),format(e.created_ms),e.intake_sha256?el('code',e.intake_sha256):'—'])):el('p','No onboarding actions recorded.','empty'))
   );
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Customer onboarding',el('p','Unable to load sample scope. Refresh the workspace.','empty')))}
 };
 return root;
}
