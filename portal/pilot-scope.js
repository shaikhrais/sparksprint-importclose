'use strict';
// Fictional scope and manually entered sample quote. No real contract, billing or intake authorization.
function pilotMoneyMinor(input,max){
 const match=/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(input.value.trim());
 if(!match)return null;const amount=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
 return Number.isSafeInteger(amount)&&amount>=0&&amount<=max?amount:null;
}
function pilotScopePanel(mode,getSelection){
 const root=el('div'),pending=new Map();let inFlight=false,requestButton=null,requestReview=null;
 function available(){return !!getSelection()}
 function sync(){if(requestButton)requestButton.disabled=inFlight||!available()||!requestReview?.checked}
 const feeField=label=>{const input=el('input');input.type='number';input.min='0';input.max='100000';input.step='0.01';input.inputMode='decimal';input.setAttribute('aria-label',label);return input};
 function approved(label){const input=el('input');input.type='checkbox';return {input,label:add(el('label',undefined,'filter-field'),input,document.createTextNode(' '+label))}}
 function action(label,path,getPayload,review,primary=false){
  const b=button(label,async()=>{
   if(inFlight||!root.isConnected||!review.checked)return;
   const payload=getPayload();if(!payload){status('Action failed: Enter valid sample inputs.');return}
   const key=path+':'+JSON.stringify(payload);let requestId=pending.get(key);if(!requestId){requestId=crypto.randomUUID();pending.set(key,requestId)}
   inFlight=true;root.querySelectorAll('button').forEach(x=>x.disabled=true);
   try{await api('/api/pilot-scope/'+path,'POST',{...payload,confirm:true,request_id:requestId});pending.delete(key);if(root.isConnected){status('Sample scope or quote receipt recorded. No commercial commitment.');await root.load()}}
   catch(e){if(root.isConnected){status('Action failed: '+e.message);await root.load()}}
   finally{inFlight=false;if(root.isConnected){root.querySelectorAll('button[data-pilot-action]').forEach(x=>x.disabled=!x._pilotReview.checked);sync()}}
  },primary?'primary':'secondary');
  b.dataset.pilotAction='true';b._pilotReview=review;b.disabled=inFlight||!review.checked;review.addEventListener('change',()=>{b.disabled=inFlight||!review.checked;sync()});return b
 }
 root.load=async()=>{
  if(hostedReplay){root.replaceChildren(panel('Sample service scope and quote',el('p','This hosted educational preview cannot save sample requests or quote drafts. Open the private local fixture workspace to practise the workflow. No real customer requests, payments or deployment.','notice')));return}
  root.replaceChildren(panel('Sample service scope and quote',el('p','Loading own-tenant sample request…')));
  try{
   const q=await api('/api/pilot-scope');if(!root.isConnected)return;
   const actions=el('div',undefined,'controls'),body=panel('Sample service scope and quote',el('p','Fictional import-only workflow. Labour value is illustrative, not measured savings or a fee. Admin-entered amounts are sample CAD quote drafts, not actual prices or a commercial commitment.'),metric('Request state',phrase(q.state),'Revision '+q.version));
   if(q.scope){const s=q.scope;body.append(add(el('div',undefined,'grid'),metric('Import checks',s.services.map(id=>SERVICE_CATALOG.find(x=>x.id===id)?.title??id).join(', '),'Stored service scope'),metric('Monthly shipments',s.shipments,'Illustrative volume'),metric('Labour cost/hour',money(s.labour_rate_minor),'Illustrative CAD assumptions'),metric('Monthly time freed',(s.monthly_minutes/60).toLocaleString('en-CA',{maximumFractionDigits:1})+' h','Based on task assumptions'),metric('Illustrative labour value',money(s.illustrative_labour_value_minor),'Not guaranteed cash savings')),el('small','Scope SHA-256: '+s.scope_sha256,'muted'))}
   if(q.quote)body.append(add(el('div',undefined,'grid'),metric('Sample setup fee',money(q.quote.setup_minor),'Manually drafted, not charged'),metric('Sample monthly fee',money(q.quote.monthly_minor),'Manually drafted, not charged')),el('small','Quote SHA-256: '+q.quote.quote_sha256,'muted'));
   requestButton=null;requestReview=null;
   if(mode==='customer'&&['not_started','withdrawn','receipt_acknowledged'].includes(q.state)){
    const c=approved('I reviewed the selected import checks and illustrative assumptions. Request a fictional scope only.');
    requestReview=c.input;requestButton=action('Request sample import scope','request',()=>{const selection=getSelection();return selection?{expected_version:q.version,...selection}:null},c.input,true);actions.append(c.label,requestButton);sync()
   }
   if(mode==='admin'&&q.state==='requested'){
    const setup=feeField('Sample setup fee CAD'),monthly=feeField('Sample monthly fee CAD'),c=approved('I reviewed these fictional fee amounts for the exact saved scope. Do not charge, activate or send anything.');
    actions.append(fieldLabel('Sample setup fee (CAD)',setup),fieldLabel('Sample monthly fee (CAD)',monthly),c.label,action('Draft sample quote','draft_quote',()=>{const s=pilotMoneyMinor(setup,10000000),m=pilotMoneyMinor(monthly,10000000);return s===null||m===null?null:{expected_version:q.version,scope_sha256:q.scope.scope_sha256,setup_minor:s,monthly_minor:m}},c.input,true));
   }
   if(mode==='customer'&&q.state==='quote_drafted'){
    const c=approved('I acknowledge receipt of this fictional quote only. No purchase, payment, contract or service activation.');
    actions.append(c.label,action('Acknowledge sample quote receipt','acknowledge',()=>({expected_version:q.version,quote_sha256:q.quote.quote_sha256}),c.input,true))
   }
   if(mode==='customer'&&q.scope&&q.state!=='withdrawn'){
    const c=approved('Withdraw this fictional plan. This does not revoke consent in the separate sample onboarding workflow.');
    actions.append(c.label,action('Withdraw sample scope','withdraw',()=>({expected_version:q.version,scope_sha256:q.scope.scope_sha256}),c.input))
   }
   if(q.state==='receipt_acknowledged')actions.append(button('Open separate sample onboarding',()=>changeView('onboarding'),'secondary'));
   body.append(actions,el('p','Source acceptance is separate. The controlled sample onboarding still requires its own authorization for all listed bundled CSVs. This quote receipt cannot authorize intake or reduce those required files.','notice'));
   root.replaceChildren(body,panel('Sample scope history',q.history.length?table(['Revision','Action','State','Role'],q.history.map(h=>[h.version,phrase(h.action),phrase(h.state),phrase(h.role)])):el('p','No sample requests recorded.','empty')));
  }catch(e){if(root.isConnected)root.replaceChildren(panel('Sample service scope and quote',el('p','Sample scope unavailable. Reopen or refresh workspace.','empty')))}
 };
 root.sync=sync;return root;
}
