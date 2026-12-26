'use strict';
// Local UI only. No fixture answer key, arbitrary image URLs or automatic confirmations.
function ocrReviewView(mode){
 const names={invoices:'Commercial invoice',receipts:'Warehouse receipt',customs:'Customs accounting document'};
 const states={waiting_to_extract:'Waiting for OCR',awaiting_review:'Verification required',verified_sample:'Verified · ready for sample import',imported_sample:'Imported · reconciled',needs_replacement:'Replacement requested'};
 const root=el('div',undefined,'ocr-review'),queue=el('div',undefined,'ocr-queue'),actions=el('div',undefined,'ocr-import-actions'),detail=el('div'),reportHistory=el('div'),message=el('p','Loading document queue…','muted');
 message.setAttribute('role','status');root.append(panel('Document verification',illustration('document-illustration.png','Illustrated sample document verification workstation','section-art'),el('p',mode==='admin'?'Check the actual sample scan against extracted text. Verify all three documents, then import the approved sample set and reconcile all ten service layers.':'Your document verification status. Original scans and review controls are restricted to the sample admin.'),queue,actions,message),detail,reportHistory);
 let selected=null;
 async function loadQueue(){
  try{const r=await api('/api/ocr/queue');if(!root.isConnected)return;queue.replaceChildren();
   for(const d of r.documents){
    const item=add(el('article',undefined,'ocr-queue-item'),el('strong',names[d.dataset]+(d.document_version===2?' · v2':'')),badge(states[d.status],['verified_sample','imported_sample'].includes(d.status)?'good':d.status==='needs_replacement'?'high':'warn'));
    if(mode==='admin'){
     const open=button(d.status==='waiting_to_extract'?'Extract sample scan':'Open scan',()=>task(async()=>{
      message.textContent='Preparing sample evidence…';const doc=await api('/api/ocr/prepare','POST',{dataset:d.dataset});if(!root.isConnected)return;selected=doc.dataset;renderDocument(doc);await loadQueue();
     }));open.dataset.action='true';open.setAttribute('aria-label',(d.status==='waiting_to_extract'?'Extract ':'Open ')+names[d.dataset]);item.append(open);
    }queue.append(item);
   }
   actions.replaceChildren();
   if(mode==='admin'){
    const allVerified=r.documents.every(d=>['verified_sample','imported_sample'].includes(d.status)),allImported=r.documents.every(d=>d.status==='imported_sample');
    if(allImported)actions.append(el('p','All three approved documents are linked to a completed sample reconciliation.','muted'));
    else{
     const run=button('Import verified set & reconcile',()=>task(async()=>{
      if(!allVerified)return;message.textContent='Importing approved sample set and running reconciliation…';
      const result=await api('/api/ocr/import','POST',{as_of:data.as_of});
      if(!root.isConnected)return;await refresh();status(result.duplicate?'Existing verified import reused.':result.documents+' reviewed document(s) imported. All ten service layers reconciled; '+result.candidate_count+' sample review candidates.');
     }),'primary');run.dataset.action='true';run.dataset.disabled=String(!allVerified);run.disabled=busy||!allVerified;
     actions.append(run,el('p','Every current document must be verified or already imported. Only new approved versions are imported; the report is published atomically.','muted'));
    }
   }
   message.textContent='Review status is saved in the local database. Persistent mode retains it after restart.';await loadPublications();
  }catch(e){if(!root.isConnected)return;if(e.status===401){resetWorkspace();status('Workspace session expired.');$('persona').focus()}else message.textContent='Queue unavailable: '+e.message}
 }
 async function loadPublications(){
  try{
   const result=await api('/api/publications');if(!root.isConnected)return;const section=panel('Reconciliation report history'),snapshot=el('div');
   if(!result.publications.length)section.append(el('p','No reconciliation has been published yet.','muted'));
   for(const p of result.publications){
    const row=add(el('div',undefined,'ocr-history-row'),add(el('div'),el('strong','Report '+p.id+' · '+p.as_of),el('p',p.candidate_count+' review candidates · '+(p.current?'Current':'Historical'),'muted')));
    row.append(button('View report '+p.id,()=>task(async()=>{
     const d=await api('/api/publication?id='+encodeURIComponent(p.id));if(!section.isConnected)return;
     const cost=d.reports.find(r=>r.rule_group==='cost_audit')?.outputs?.landed_costs?.[0];const findings=d.reports.flatMap(r=>r.findings);
     snapshot.replaceChildren(el('h3','Report '+d.id+' · '+d.as_of),el('p',d.current?'Current snapshot':'Historical snapshot · read only'),el('p',findings.length+' review candidates'),...(cost?[el('p','Accepted units: '+cost.accepted_qty+' · Recorded total: '+(cost.total_minor===null?'Unavailable':money(cost.total_minor,cost.currency))+' · '+phrase(cost.state))]:[]),...findings.map(f=>el('p',f.rule_code+' · '+f.title,'muted')));
    })));section.append(row);
   }
   section.append(snapshot);reportHistory.replaceChildren(section);
  }catch(e){if(root.isConnected)reportHistory.replaceChildren(el('p','Report history unavailable: '+e.message,'muted'))}
 }
 async function loadVersions(doc,title){
  try{const h=await api('/api/ocr/history?dataset='+encodeURIComponent(doc.dataset));if(!title.isConnected)return;
   if(h.documents.length>1){const versions=el('div',undefined,'ocr-history');versions.append(el('h3','Document versions'));
    for(const d of h.documents){const b=button('Version '+d.document_version+' · '+states[d.status],()=>task(async()=>{const prior=await api('/api/ocr/document?dataset='+encodeURIComponent(doc.dataset)+'&digest='+encodeURIComponent(d.review_digest));if(title.isConnected)renderDocument(prior,d.document_version!==h.documents[0].document_version)}));b.dataset.action='true';b.disabled=busy;versions.append(b)}
    title.append(versions);
   }
  }catch(e){if(title.isConnected)title.append(el('p','Version history unavailable.','muted'))}
 }
 function renderDocument(doc,historical=false){
  detail.replaceChildren();const r=doc.receipt,locked=historical||doc.status!=='awaiting_review',fields=r.fields;
  const title=panel(names[doc.dataset]+' · version '+doc.document_version,badge(states[doc.status],['verified_sample','imported_sample'].includes(doc.status)?'good':doc.status==='needs_replacement'?'high':'warn'),el('p',r.format.toUpperCase()+' · page 1 · '+r.engine+' · confidence threshold '+r.threshold+'%'));
  if(historical)title.append(el('p','Historical document · read-only evidence','muted'));
  if(doc.parent_digest)title.append(el('p','Amendment reason: '+doc.replacement_reason),el('p','Supersedes review SHA-256: '+doc.parent_digest,'ocr-hash'));
  const amendReason=el('input');amendReason.id='ocr-amend-reason';amendReason.maxLength=250;amendReason.value=doc.return_reason??'';const amendLabel=el('label','Amendment / replacement reason');amendLabel.htmlFor=amendReason.id;
  const amend=button('Generate revised sample',()=>{if(amendReason.value.trim().length<8)return;task(async()=>{
   const updated=await api('/api/ocr/replace','POST',{dataset:doc.dataset,digest:doc.review_digest,reason:amendReason.value});if(!title.isConnected)return;renderDocument(updated);await loadQueue();status('Version 2 created. Verify the new scan; prior evidence and published report remain unchanged.');
  })},'primary');amend.dataset.action='true';
  const updateAmend=()=>{amend.dataset.disabled=String(amendReason.value.trim().length<8);amend.disabled=busy||amendReason.value.trim().length<8};amendReason.addEventListener('input',updateAmend);
  if(!historical&&doc.document_version===1&&['verified_sample','imported_sample','needs_replacement'].includes(doc.status)){title.append(amendLabel,amendReason,amend,el('p','Uses one built-in revised sample, not a customer upload.','muted'));updateAmend()}
  const source=el('section',undefined,'panel ocr-source'),canvas=el('canvas');canvas.width=r.width;canvas.height=r.height;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Original sample scan with selected field highlighted');canvas.textContent='Scan preview requires canvas support.';
  const sourceStatus=el('p','Loading verified scan image…','muted');sourceStatus.setAttribute('role','status');source.append(el('h2','Original scan'),sourceStatus,canvas,el('p','Amber = low confidence; red = missing evidence; blue = selected field.','muted'),el('p','Original SHA-256: '+r.original_sha,'ocr-hash'),el('p','Normalized image SHA-256: '+r.image_sha,'ocr-hash'));
  const review=el('section',undefined,'panel ocr-fields');review.append(el('h2','Extracted fields'));
  const progress=el('p',undefined,'muted');progress.setAttribute('role','status');review.append(progress);
  const models=[],image=new Image(),ctx=canvas.getContext('2d');let imageReady=false,activeField=fields[0]?.field;
  const approvalByField=new Map((doc.approval?.decisions??[]).map(d=>[d.field,d]));
  const submit=button('Approve verified sample',()=>{if(!ready())return;task(async()=>{
   const decisions=models.map(m=>({field:m.f.field,value:m.value.value,verified_against_image:m.checked.checked,reason:m.reason.value}));
   const updated=await api('/api/ocr/review','POST',{dataset:doc.dataset,digest:doc.review_digest,decisions});if(!root.isConnected||selected!==doc.dataset)return;renderDocument(updated);await loadQueue();status('Sample review recorded. No canonical data or report was changed.');
  })},'primary');
  submit.dataset.action='true';
  const reason=el('input');reason.id='ocr-replacement-reason';reason.maxLength=250;const reasonLabel=el('label','Replacement reason');reasonLabel.htmlFor=reason.id;
  const returnBtn=button('Request replacement scan',()=>{if(reason.value.trim().length<8)return;task(async()=>{
   const updated=await api('/api/ocr/return','POST',{dataset:doc.dataset,digest:doc.review_digest,reason:reason.value});if(!root.isConnected||selected!==doc.dataset)return;renderDocument(updated);await loadQueue();status('Replacement requested. No new scan was uploaded.');
  })});returnBtn.dataset.action='true';
  function ready(){return !locked&&imageReady&&models.length===fields.length&&models.every(m=>m.f.state!=='missing_evidence'&&m.checked.checked&&m.value.value.trim()===m.value.value&&m.value.value.length>0&&((m.f.state!=='low_confidence'&&m.value.value===m.f.text)||m.reason.value.trim().length>=8))}
  function update(){
   const count=models.filter(m=>m.checked.checked).length;progress.textContent=count+' / '+fields.length+' fields confirmed against the image';
   submit.dataset.disabled=String(!ready());submit.disabled=busy||!ready();
   returnBtn.dataset.disabled=String(reason.value.trim().length<8);returnBtn.disabled=busy||reason.value.trim().length<8;
  }
  function draw(){
   if(!imageReady||!ctx)return;ctx.clearRect(0,0,r.width,r.height);ctx.drawImage(image,0,0);
   for(const f of fields){if(f.state==='awaiting_review'&&f.field!==activeField)continue;
    const boxes=f.words.length?f.words.map(w=>w.bbox):[f.region];
    ctx.strokeStyle=f.field===activeField?'#176bd3':f.state==='missing_evidence'?'#b91c1c':'#c27a00';ctx.lineWidth=f.field===activeField?6:4;
    for(const [x,y,w,h] of boxes)ctx.strokeRect(x-4,y-4,w+8,h+8);
   }
  }
  for(const f of fields){
   const id='ocr-'+f.field,record=approvalByField.get(f.field),section=el('div',undefined,'ocr-field');
   const label=el('label',f.label);label.htmlFor=id;const value=el('input');value.id=id;value.type='text';value.maxLength=128;value.value=record?.value??f.text;value.disabled=locked||f.state==='missing_evidence';value.autocomplete='off';
   const reasonInput=el('input');reasonInput.id=id+'-reason';reasonInput.maxLength=250;reasonInput.value=record?.reason??'';reasonInput.disabled=locked||f.state==='missing_evidence';
   const reasonLabel=el('label','Confirmation / correction reason');reasonLabel.htmlFor=reasonInput.id;
   const checked=el('input');checked.type='checkbox';checked.id=id+'-checked';checked.checked=Boolean(record);checked.disabled=locked||f.state==='missing_evidence';const checkLabel=el('label','Verified against image');checkLabel.htmlFor=checked.id;
   const select=()=>{activeField=f.field;draw();for(const m of models)m.section.classList.toggle('ocr-selected',m.f.field===activeField)};
   const selectBtn=button('Highlight on scan',select);selectBtn.setAttribute('aria-label','Highlight '+f.label);
   section.append(add(el('div',undefined,'ocr-field-head'),label,badge(f.confidence===null?'Missing evidence':f.confidence.toFixed(1)+'% OCR',f.state==='missing_evidence'?'high':f.state==='low_confidence'?'warn':'good')),el('p','OCR read: '+(f.text||'Unavailable'),'muted'),value,selectBtn);
   if(f.state==='missing_evidence')section.append(el('p','A replacement scan is required; do not enter an invented value.','muted'));
   else section.append(reasonLabel,reasonInput,add(el('div',undefined,'ocr-check'),checked,checkLabel));
   models.push({f,value,checked,reason:reasonInput,section});review.append(section);
   section.addEventListener('focusin',select);value.addEventListener('input',()=>{checked.checked=false;update()});reasonInput.addEventListener('input',()=>{checked.checked=false;update()});checked.addEventListener('change',update);
  }
  reason.addEventListener('input',update);
  if(!locked)review.append(el('p','Low-confidence fields and changed values require a reason of at least 8 characters. Confirm each field manually.','muted'),submit,el('hr'),reasonLabel,reason,returnBtn);
  if(doc.status==='verified_sample'||doc.status==='imported_sample')review.append(el('p',(doc.imported?'Reviewed derivative imported and linked to reconciliation. ':'Reviewed values are ready for the approved-set import. ')+doc.correction_count+' corrections recorded.'),el('p','Approval SHA-256: '+doc.approval_digest,'ocr-hash'),el('p','Sample reviewer: '+doc.actor,'muted'));
  if(doc.imported)review.append(el('p','Import batch: '+doc.imported.batch_id,'ocr-hash'));
  if(doc.status==='needs_replacement')review.append(el('p','Replacement requested: '+doc.return_reason),el('p','Only the built-in version 2 replacement is available. No arbitrary uploads.','muted'));
  const split=add(el('div',undefined,'ocr-split'),source,review);detail.append(title,ocrLayoutControls(split),split);update();loadVersions(doc,title);
  if(models[0])models[0].section.classList.add('ocr-selected');
  image.onload=()=>{if(!canvas.isConnected)return;if(!ctx||image.naturalWidth!==r.width||image.naturalHeight!==r.height){sourceStatus.textContent='Image size mismatch. Approval disabled.';return}imageReady=true;sourceStatus.textContent='Digest-verified normalized source image';draw();update()};
  image.onerror=()=>{if(canvas.isConnected){sourceStatus.textContent='Scan unavailable. Approval disabled.';imageReady=false;update()}};
  image.src=scopedAsset('/api/ocr/image?dataset='+encodeURIComponent(doc.dataset)+'&digest='+encodeURIComponent(doc.review_digest));
 }
 root.load=loadQueue;return root;
}
