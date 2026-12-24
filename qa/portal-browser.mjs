// Real browser QA: locally installed Playwright and Chromium only; no provider or external traffic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
import {makeFixtureScan,prepareScan,fixtureReviewerDecisions} from '../src/ocr-import.ts';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
let p;
try{
 p=createPortal(false);await new Promise((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});const base='http://127.0.0.1:'+p.server.address().port;
 const errors=[],external=[];
 const watch=async page=>{
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});
  return page;
 };
 const desktop=await watch(await browser.newPage({viewport:{width:1440,height:960}}));
 const open=async(page,persona)=>{await page.locator('#persona').selectOption(persona);await page.getByRole('button',{name:'Open workspace'}).click();await page.locator('#workspace').waitFor({state:'visible'});await page.locator('#switch').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('switch').disabled);};
 const step=async(page,label,path)=>{
  const response=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST');
  await page.getByRole('button',{name:label,exact:true}).click();assert.equal((await response).status(),200);
  await page.waitForFunction(()=>!document.getElementById('switch').disabled&&document.getElementById('status').textContent.includes('Sample workflow step completed'));
 };
 const snapshot=async(page,file)=>{if(process.env.QA_SCREENSHOTS){mkdirSync(process.env.QA_SCREENSHOTS,{recursive:true,mode:0o700});await page.screenshot({path:join(process.env.QA_SCREENSHOTS,file),fullPage:true})}};
 const noOverflow=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await desktop.goto(base);
 await desktop.keyboard.press('Tab');assert.equal(await desktop.evaluate(()=>document.activeElement?.textContent),'Skip to main content');await desktop.keyboard.press('Enter');
 assert.equal(await desktop.evaluate(()=>document.activeElement?.id),'main');
 await open(desktop,'admin-a');await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();
 assert.equal(await desktop.getByLabel('Reconciliation as of').count(),1);
 assert.equal(await desktop.getByRole('button',{name:'2. Approve mappings & promote'}).isDisabled(),true);
 await step(desktop,'1. Stage 16 sample files','/api/stage');await step(desktop,'2. Approve mappings & promote','/api/promote');await step(desktop,'3. Run reconciliation','/api/reconcile');
 await desktop.getByRole('button',{name:'Overview',exact:true}).click();await desktop.getByText('CAD 23,110.00',{exact:true}).waitFor();
 assert.equal(await desktop.locator('.layer-row').count(),10);await desktop.locator('.port-art').waitFor({state:'visible'});await desktop.waitForFunction(()=>document.querySelector('.port-art')?.naturalWidth===900);assert.equal(await desktop.locator('[aria-current="page"]').textContent(),'Overview');
 await noOverflow(desktop);await snapshot(desktop,'admin-desktop.png');

 // W03.A and W09.A/B: exercise exact sample onboarding and evidence request in the UI.
 const nav=async(label,heading)=>{await desktop.getByRole('button',{name:label,exact:true}).click();await desktop.getByRole('heading',{name:heading,exact:true}).waitFor()};
 const waitAction=async(label,path)=>{const response=desktop.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST');await desktop.getByRole('button',{name:label,exact:true}).first().click();assert.equal((await response).status(),200)};
 await nav('Customer onboarding','Controlled sample onboarding');
 await waitAction('Propose seven-day sample scope','/api/onboarding/propose');
 await desktop.getByText('Awaiting explicit sample customer authorization.',{exact:true}).waitFor();
 await open(desktop,'customer-a');await nav('Customer onboarding','Controlled sample onboarding');
 await waitAction('Authorize listed sample files','/api/onboarding/authorize');
 await desktop.getByText('Customer authorized the listed sample scope. Awaiting admin source acceptance.',{exact:true}).waitFor();
 await open(desktop,'admin-a');await nav('Customer onboarding','Controlled sample onboarding');
 await waitAction('Accept verified sample scope','/api/onboarding/accept');
 await desktop.getByRole('button',{name:'Stage and verify approved sample files',exact:true}).waitFor();
 await waitAction('Stage and verify approved sample files','/api/onboarding/intake');
 await desktop.getByText('Exact bundled sample files staged and verified.',{exact:true}).waitFor();
 await nav('Operations and activity','Operations and activity');await desktop.getByRole('heading',{name:'Job health',exact:true}).waitFor();await noOverflow(desktop);
 await nav('Evidence requests','Evidence requests');await waitAction('Create sample request','/api/evidence-requests/create');await desktop.getByRole('cell',{name:'requested',exact:true}).waitFor();
 await open(desktop,'customer-a');await nav('Evidence requests','Evidence requests');await waitAction('Submit sample reply','/api/evidence-requests/respond');await desktop.getByRole('cell',{name:'responded',exact:true}).waitFor();
 await nav('Operations and activity','Operations and activity');assert.equal(await desktop.getByRole('heading',{name:'Job health',exact:true}).count(),0);
 await open(desktop,'admin-a');await nav('Evidence requests','Evidence requests');await waitAction('Close request','/api/evidence-requests/close');await desktop.getByRole('cell',{name:'closed',exact:true}).waitFor();

 await desktop.getByRole('button',{name:'Exception tasks',exact:true}).click();
 await desktop.getByRole('heading',{name:'Exception management',exact:true}).waitFor();
 assert.equal(await desktop.getByRole('button',{name:'Assign',exact:true}).count(),9);
 assert.equal(await desktop.getByRole('button',{name:'Acknowledge',exact:true}).count(),9);
 await desktop.getByRole('button',{name:'In review',exact:true}).first().click();
 await desktop.waitForFunction(()=>document.getElementById('status').textContent.includes('Review progress recorded'));
 const movedLane=desktop.locator('.kanban-lane').filter({has:desktop.getByRole('heading',{name:'In review · 1',exact:true})});
 await movedLane.getByRole('button',{name:'View timeline',exact:true}).click();
 await movedLane.getByRole('cell',{name:'state changed',exact:true}).waitFor();
 await noOverflow(desktop);await snapshot(desktop,'exception-queue.png');

 await desktop.getByRole('button',{name:'Review queue',exact:true}).click();
 const first=desktop.getByRole('button',{name:'View evidence'}).first();await first.click();
 const dialog=desktop.getByRole('dialog');await dialog.waitFor();assert.ok(await dialog.getAttribute('aria-labelledby'));assert.equal(await desktop.evaluate(()=>document.activeElement?.id),'close');
 await desktop.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await first.evaluate(el=>el===document.activeElement),true);
 await first.click();const load=dialog.getByRole('button',{name:'Load normalized source rows'});const evidenceResponse=desktop.waitForResponse(r=>new URL(r.url()).pathname==='/api/evidence');await load.click();assert.equal((await evidenceResponse).status(),200);
 await dialog.locator('.evidence-row code').filter({hasText:'{'}).first().waitFor();await snapshot(desktop,'admin-evidence.png');
 await dialog.getByRole('button',{name:'Reviewed (sample)',exact:true}).click();await desktop.waitForFunction(()=>document.getElementById('status').textContent.includes('Review event recorded'));await desktop.getByText('Reviewed (sample)',{exact:true}).waitFor();
 // W17 actual OCR image and manual-confirmation UI; only the QA driver knows fixture truth.
 await desktop.getByRole('button',{name:'Document verification',exact:true}).click();
 await desktop.getByRole('button',{name:'Extract Commercial invoice',exact:true}).click();
 await desktop.getByText('Digest-verified normalized source image',{exact:true}).waitFor();
 assert.equal(await desktop.getByRole('button',{name:'Approve verified sample'}).isDisabled(),true);
 assert.equal(await desktop.locator('.ocr-check input:checked').count(),0);
 assert.equal(await desktop.locator('canvas').evaluate(c=>c.width===1600&&c.height===1400),true);
 const decisions=fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception','invoices')));
 for(const d of decisions){
  await desktop.locator('#ocr-'+d.field).fill(d.value);
  await desktop.locator('#ocr-'+d.field+'-reason').fill(d.reason);
  await desktop.locator('#ocr-'+d.field+'-checked').check();
 }
 assert.equal(await desktop.getByRole('button',{name:'Approve verified sample'}).isEnabled(),true);
 await desktop.getByRole('button',{name:'Highlight INVOICE ID',exact:true}).click();
 assert.equal(await desktop.locator('.ocr-selected').count(),1);
 await noOverflow(desktop);await snapshot(desktop,'admin-ocr-before.png');
 await desktop.getByRole('button',{name:'Approve verified sample'}).click();
 await desktop.getByText('Sample reviewer: PORTAL_ADMIN_A',{exact:true}).waitFor();
 await desktop.waitForFunction(()=>!document.getElementById('switch').disabled);await snapshot(desktop,'admin-ocr-verified.png');
 // W18: approve the other two scans and trigger the atomic supplemental import.
 for(const [dataset,label] of [['receipts','Warehouse receipt'],['customs','Customs accounting document']]){
  await desktop.getByRole('button',{name:'Extract '+label,exact:true}).click();
  await desktop.getByText('Digest-verified normalized source image',{exact:true}).waitFor();
  for(const d of fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception',dataset)))){
   await desktop.locator('#ocr-'+d.field).fill(d.value);
   await desktop.locator('#ocr-'+d.field+'-reason').fill(d.reason);
   await desktop.locator('#ocr-'+d.field+'-checked').check();
  }
  await desktop.getByRole('button',{name:'Approve verified sample'}).click();
  await desktop.getByText('Sample reviewer: PORTAL_ADMIN_A',{exact:true}).waitFor();
  await desktop.waitForFunction(()=>!document.getElementById('switch').disabled);
 }
 const imported=desktop.waitForResponse(r=>new URL(r.url()).pathname==='/api/ocr/import');
 await desktop.getByRole('button',{name:'Import verified set & reconcile'}).click();assert.equal((await imported).status(),200);
 await desktop.getByText('Imported · reconciled',{exact:true}).first().waitFor();
 await desktop.waitForFunction(()=>!document.getElementById('switch').disabled);
 assert.equal(await desktop.getByText('Imported · reconciled',{exact:true}).count(),3);
 // Supplemental OCR with unchanged evidence reuses the initial CSV publication.
 await desktop.waitForFunction(()=>document.querySelectorAll('.ocr-history-row').length===1);
 const beforeAmendment=await desktop.locator('.ocr-history-row button').allTextContents();
 assert.equal(new Set(beforeAmendment).size,1);
 await snapshot(desktop,'admin-ocr-imported.png');
 // W19: generate a single controlled amended invoice and verify all new fields.
 await desktop.getByRole('button',{name:'Open Commercial invoice',exact:true}).click();
 await desktop.getByRole('button',{name:'Generate revised sample',exact:true}).waitFor();
 await desktop.getByLabel('Amendment / replacement reason').fill('Controlled browser QA invoice amendment');
 await desktop.getByRole('button',{name:'Generate revised sample',exact:true}).click();
 await desktop.getByRole('heading',{name:'Commercial invoice · version 2',exact:true}).waitFor();
 await desktop.getByText('Digest-verified normalized source image',{exact:true}).waitFor();
 for(const d of fixtureReviewerDecisions('exception',prepareScan(makeFixtureScan('exception','invoices',undefined,2)),2)){
  await desktop.locator('#ocr-'+d.field).fill(d.value);
  await desktop.locator('#ocr-'+d.field+'-reason').fill(d.reason);
  await desktop.locator('#ocr-'+d.field+'-checked').check();
 }
 await desktop.getByRole('button',{name:'Approve verified sample'}).click();
 await desktop.getByText('Sample reviewer: PORTAL_ADMIN_A',{exact:true}).waitFor();
 await desktop.waitForFunction(()=>!document.getElementById('switch').disabled);
 await desktop.getByRole('button',{name:'Import verified set & reconcile'}).click();
 await desktop.getByText('Imported · reconciled',{exact:true}).first().waitFor();
 await desktop.waitForFunction(()=>!document.getElementById('switch').disabled);
 // One initial CSV/supplemental publication and one amended publication; scope to history rows, not menu labels.
 await desktop.waitForFunction(()=>document.querySelectorAll('.ocr-history-row').length===2);
 const afterAmendment=await desktop.locator('.ocr-history-row button').allTextContents();
 assert.equal(new Set(afterAmendment).size,2);
 assert.deepEqual(afterAmendment.slice(1),beforeAmendment);
 assert.equal(await desktop.locator('.ocr-history-row').filter({hasText:'· Current'}).count(),1);
 assert.equal(await desktop.locator('.ocr-history-row').filter({hasText:'· Historical'}).count(),1);
 await snapshot(desktop,'admin-ocr-revised.png');
 // Reviews are run-scoped. Changed evidence must receive a new review rather than inheriting the prior annotation.
 await desktop.getByRole('button',{name:'Review queue',exact:true}).click();
 await desktop.getByText('Awaiting review',{exact:true}).first().waitFor();
 assert.equal(await desktop.getByText('Reviewed (sample)',{exact:true}).count(),0);
 await first.click();
 await dialog.getByRole('button',{name:'Reviewed (sample)',exact:true}).click();
 await desktop.waitForFunction(()=>document.getElementById('status').textContent.includes('Review event recorded'));
 await desktop.getByText('Reviewed (sample)',{exact:true}).waitFor();
 // W21 approve the exact customer-view snapshot, then exercise download and receipt as the customer.
 await desktop.getByRole('button',{name:'Review reports',exact:true}).click();
 await desktop.getByRole('button',{name:'Inspect exact customer preview'}).click();
 await desktop.getByRole('heading',{name:'Ten service layers',exact:true}).waitFor();
 await desktop.getByRole('button',{name:'Approve release for customer',exact:true}).click();
 await desktop.waitForFunction(()=>document.getElementById('status').textContent.includes('approved locally'));
 await desktop.getByRole('link',{name:'Evidence package ZIP',exact:true}).waitFor();
 await noOverflow(desktop);await snapshot(desktop,'admin-review-export.png');
 await open(desktop,'customer-a');assert.equal(await desktop.locator('#jobs-nav').isVisible(),false);await desktop.getByRole('button',{name:'Review queue',exact:true}).click();await desktop.getByText('Reviewed (sample)',{exact:true}).waitFor();await first.click();assert.equal(await dialog.getByRole('button',{name:'Load normalized source rows'}).count(),0);await desktop.keyboard.press('Escape');
 await desktop.getByRole('button',{name:'Review reports',exact:true}).click();
 await desktop.getByRole('link',{name:'Evidence package ZIP',exact:true}).waitFor();
 assert.equal(await desktop.getByRole('button',{name:'Approve release for customer'}).count(),0);
 const downloadPromise=desktop.waitForEvent('download');
 await desktop.getByRole('link',{name:'Evidence package ZIP',exact:true}).click();
 assert.match((await downloadPromise).suggestedFilename(),/^importclose-review-\d+\.zip$/);
 await desktop.getByRole('button',{name:'Acknowledge receipt',exact:true}).click();
 await desktop.getByText('Receipt acknowledged',{exact:true}).waitFor();
 await noOverflow(desktop);await snapshot(desktop,'customer-review-export.png');
 await desktop.getByRole('button',{name:'Document verification',exact:true}).click();await desktop.getByText('Imported · reconciled',{exact:true}).first().waitFor();assert.equal(await desktop.locator('canvas').count(),0);assert.equal(await desktop.locator('.ocr-check').count(),0);
 await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();assert.equal(await desktop.getByRole('button',{name:'1. Stage 16 sample files'}).count(),0);
 await desktop.getByRole('button',{name:'Close workspace'}).click();await desktop.locator('#welcome').waitFor();assert.equal(await desktop.locator('#content').textContent(),'');assert.equal(await desktop.evaluate(async()=> (await fetch('/api/dashboard')).status),401);
 await open(desktop,'admin-b');await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();
 await step(desktop,'1. Stage 16 sample files','/api/stage');await step(desktop,'2. Approve mappings & promote','/api/promote');await step(desktop,'3. Run reconciliation','/api/reconcile');
 await desktop.getByRole('button',{name:'Reconciliation jobs',exact:true}).click();
 await desktop.getByRole('button',{name:'Queue reconciliation',exact:true}).click();
 await desktop.waitForFunction(()=>document.getElementById('status').textContent.includes('Sample job queued'));
 await desktop.getByRole('button',{name:'Process one due job',exact:true}).click();
 await desktop.getByText('0 candidate findings · No report or exception writes retained',{exact:true}).waitFor();
 await desktop.getByRole('button',{name:'View attempts',exact:true}).click();
 await desktop.getByRole('cell',{name:'succeeded',exact:true}).waitFor();
 await noOverflow(desktop);await snapshot(desktop,'reconciliation-jobs.png');
 for(const width of [320,390,768]){
  const mobile=await watch(await browser.newPage({viewport:{width,height:844},isMobile:width<768,deviceScaleFactor:1,hasTouch:width<768}));
  try{
   await mobile.goto(base);await open(mobile,'customer-b');await mobile.getByText('CAD 16,560.00',{exact:true}).waitFor();assert.equal(await mobile.locator('.layer-row').count(),10);
   await noOverflow(mobile);await snapshot(mobile,'customer-'+width+'.png');
   for(const nav of ['Service layers','Review queue','Exception tasks','Review reports','Document verification','Customer onboarding','Operations and activity','Evidence requests','Landed cost','Data workflow']){assert.equal(await mobile.locator('#nav').isVisible(),false);await mobile.locator('#nav-toggle').click();await mobile.locator('#nav').getByRole('button',{name:nav,exact:true}).click();assert.equal(await mobile.locator('#nav').isVisible(),false);assert.equal(await mobile.locator('[aria-current="page"]').textContent(),nav);await noOverflow(mobile);if(nav==='Landed cost')await mobile.getByText('CAD 33.12',{exact:true}).waitFor()}
   await mobile.getByRole('button',{name:'Close workspace'}).click();await mobile.locator('#welcome').waitFor();assert.equal(await mobile.locator('#content').textContent(),'');
  }finally{await mobile.close()}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: Chromium desktop admin workflow, evidence and keyboard focus, OCR manual field review, versioned atomic intake, exception task workflow, approved review exports and customer receipt, local reconciliation jobs, controlled onboarding, scoped operations and structured evidence requests, same-tenant read-only customer, logout, clean tenant 320/390/768px navigation and no horizontal page overflow; no external requests. Manual visual and assistive-technology review still required.');
}finally{await browser.close();if(p)await p.close()}
