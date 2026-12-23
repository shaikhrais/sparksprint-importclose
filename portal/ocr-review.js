'use strict';
// Local UI only. No fixture answer key, arbitrary image URLs or automatic confirmations.
function ocrReviewView(mode){
 const names={invoices:'Commercial invoice',receipts:'Warehouse receipt',customs:'Customs accounting document'};
 const states={waiting_to_extract:'Waiting for OCR',awaiting_review:'Verification required',verified_sample:'Verified · ready for sample import',imported_sample:'Imported · reconciled',needs_replacement:'Replacement requested'};
 const root=el('div',undefined,'ocr-review'),queue=el('div',undefined,'ocr-queue'),actions=el('div',undefined,'ocr-import-actions'),detail=el('div'),message=el('p','Loading document queue…','muted');
 message.setAttribute('role','status');root.append(panel('Document verification',el('p',mode==='admin'?'Check the actual sample scan against extracted text. Verify all three documents, then import the approved sample set and reconcile all ten service layers.':'Your document verification status. Original scans and review controls are restricted to the sample admin.'),queue,actions,message),detail);
 let selected=null;
 async function loadQueue(){
  try{const r=await api('/api/ocr/queue');if(!root.isConnected)return;queue.replaceChildren();
   for(const d of r.documents){
    const item=add(el('article',undefined,'ocr-queue-item'),el('strong',names[d.dataset]),badge(states[d.status],['verified_sample','imported_sample'].includes(d.status)?'good':d.status==='needs_replacement'?'high':'warn'));
    if(mode==='admin'){
     const open=button(d.status==='waiting_to_extract'?'Extract sample scan':'Open scan',()=>task(async()=>{
      message.textContent='Preparing sample evidence…';const doc=await api('/api/ocr/prepare','POST',{dataset:d.dataset});if(!root.isConnected)return;selected=doc.dataset;renderDocument(doc);await loadQueue();
     }));open.dataset.action='true';open.setAttribute('aria-label',(d.status==='waiting_to_extract'?'Extract ':'Open ')+names[d.dataset]);item.append(open);
    }queue.append(item);
   }
   actions.replaceChildren();
   if(mode==='admin'){
    const allVerified=r.documents.every(d=>d.status==='verified_sample'),allImported=r.documents.every(d=>d.status==='imported_sample');
    if(allImported)actions.append(el('p','All three approved documents are linked to a completed sample reconciliation.','muted'));
    else{
     const run=button('Import verified set & reconcile',()=>task(async()=>{
      if(!allVerified)return;message.textContent='Importing approved sample set and running reconciliation…';
      const result=await api('/api/ocr/import','POST',{as_of:data.as_of});
      if(!root.isConnected)return;await refresh();status(result.duplicate?'Existing verified import reused.':'Three reviewed documents imported. All ten service layers reconciled; '+result.candidate_count+' sample review candidates.');
     }),'primary');run.dataset.action='true';run.dataset.disabled=String(!allVerified);run.disabled=busy||!allVerified;
     actions.append(run,el('p','All three documents must be verified. The import and report publication succeed together or roll back together.','muted'));
    }
   }
   message.textContent='Review status is saved in the local database. Persistent mode retains it after restart.';
  }catch(e){if(!root.isConnected)return;if(e.status===401){resetWorkspace();status('Workspace session expired.');$('persona').focus()}else message.textContent='Queue unavailable: '+e.message}
 }
 function renderDocument(doc){
  detail.replaceChildren();const r=doc.receipt,locked=doc.status!=='awaiting_review',fields=r.fields;
  const title=panel(names[doc.dataset],badge(states[doc.status],['verified_sample','imported_sample'].includes(doc.status)?'good':doc.status==='needs_replacement'?'high':'warn'),el('p',r.format.toUpperCase()+' · page 1 · '+r.engine+' · confidence threshold '+r.threshold+'%'));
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
  if(doc.status==='needs_replacement')review.append(el('p','Replacement requested: '+doc.return_reason),el('p','No replacement upload is enabled in this rehearsal.','muted'));
  detail.append(title,add(el('div',undefined,'ocr-split'),source,review));update();
  if(models[0])models[0].section.classList.add('ocr-selected');
  image.onload=()=>{if(!canvas.isConnected)return;if(!ctx||image.naturalWidth!==r.width||image.naturalHeight!==r.height){sourceStatus.textContent='Image size mismatch. Approval disabled.';return}imageReady=true;sourceStatus.textContent='Digest-verified normalized source image';draw();update()};
  image.onerror=()=>{if(canvas.isConnected){sourceStatus.textContent='Scan unavailable. Approval disabled.';imageReady=false;update()}};
  image.src='/api/ocr/image?dataset='+encodeURIComponent(doc.dataset)+'&digest='+encodeURIComponent(doc.review_digest);
 }
 root.load=loadQueue;return root;
}
