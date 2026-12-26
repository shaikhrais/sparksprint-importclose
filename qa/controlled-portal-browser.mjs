import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortal} from '../src/portal.ts';
const {chromium}=createRequire(import.meta.url)('playwright');
const dir=mkdtempSync(join(tmpdir(),'ic-controlled-ui-')),browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let portal;
try{
 portal=createPortal(false,dir,{controlled:true});await new Promise((resolve,reject)=>{portal.server.once('error',reject);portal.server.listen(0,'127.0.0.1',resolve)});
 const base='http://127.0.0.1:'+portal.server.address().port,external=[],errors=[];
 async function open(persona){
  const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});
  await page.goto(base);await page.locator('#persona').selectOption(persona);await page.getByRole('button',{name:'Open workspace'}).click();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('switch').disabled);return page;
 }
 const nav=async(page,name)=>page.getByRole('button',{name,exact:true}).click();
 const act=async(page,label,path)=>{const result=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST');await page.getByRole('button',{name:label,exact:true}).click();assert.equal((await result).status(),200);};
 const a=await open('admin-a'),customer=await open('customer-a');
 await nav(a,'Data workflow');assert.equal(await a.getByRole('button',{name:'1. Stage 16 sample files',exact:true}).isDisabled(),true);assert.equal(await a.getByRole('button',{name:'2. Approve mappings & promote',exact:true}).isDisabled(),true);
 await nav(a,'Customer onboarding');await act(a,'Propose seven-day sample scope','/api/onboarding/propose');
 await nav(customer,'Customer onboarding');await act(customer,'Authorize listed sample files','/api/onboarding/authorize');
 await a.getByRole('button',{name:'Refresh',exact:true}).click();await act(a,'Accept verified sample scope','/api/onboarding/accept');
 await act(a,'Stage and verify approved sample files','/api/onboarding/intake');await a.getByText('intake verified',{exact:true}).first().waitFor();
 await nav(a,'Data workflow');assert.equal(await a.getByRole('button',{name:'1. Stage 16 sample files',exact:true}).isDisabled(),true);
 await act(a,'2. Approve mappings & promote','/api/promote');await act(a,'3. Run reconciliation','/api/reconcile');
 await nav(a,'Reconciliation jobs');await a.getByText('Only one-time approved fixture jobs are allowed. No recurring schedule or automatic worker.',{exact:true}).waitFor();
 assert.equal(await a.getByRole('button',{name:'Enable schedule',exact:true}).count(),0);
 await act(a,'Queue reconciliation','/api/jobs/enqueue');await a.getByText(/Scope fingerprint:/).first().waitFor();
 await act(a,'Process one due job','/api/jobs/tick');await a.getByText('succeeded',{exact:true}).first().waitFor();
 const tenant='TENANT-DEMO-A',actor='PORTAL_ADMIN_A',asOf='2026-12-23';
 const earlier=portal.jobs.list(tenant,actor).jobs.find(j=>j.state==='succeeded');assert.ok(earlier);
 const request=()=>({request_id:randomUUID(),mode:'dry_run',as_of:asOf,due_ms:Date.now()+3600000});
 const old=portal.jobs.enqueue(tenant,actor,request());
 for(let i=0;i<52;i++){const row=portal.jobs.enqueue(tenant,actor,request());portal.jobs.control(tenant,actor,row.id,row.version,'cancel')}
 // Actual browser reload of the queue must show the older unfinished job and its controls.
 await a.getByRole('button',{name:'Refresh',exact:true}).click();
 const oldCard=a.getByText('Job #'+old.id+' · '+asOf,{exact:true}).locator('..');
 await oldCard.getByRole('button',{name:'Cancel job',exact:true}).waitFor();
 await a.getByRole('button',{name:'Older finished jobs',exact:true}).click();
 const earlierCard=a.getByText('Job #'+earlier.id+' · '+earlier.as_of,{exact:true}).locator('..');
 await earlierCard.getByRole('button',{name:'View attempts',exact:true}).waitFor();
 await oldCard.getByRole('button',{name:'Cancel job',exact:true}).waitFor();
 await earlierCard.getByRole('button',{name:'View attempts',exact:true}).click();
 await earlierCard.getByRole('table').waitFor();assert.match(await earlierCard.getByRole('table').innerText(),/succeeded/);
 await a.getByRole('button',{name:'Latest finished jobs',exact:true}).click();
 await a.getByRole('button',{name:'Older finished jobs',exact:true}).waitFor();
 await oldCard.getByRole('button',{name:'Cancel job',exact:true}).waitFor();
 await act(a,'Queue reconciliation','/api/jobs/enqueue');await a.getByText('queued',{exact:true}).first().waitFor();
 await nav(a,'Data workflow');
 await customer.getByRole('button',{name:'Refresh',exact:true}).click();await act(customer,'Revoke sample scope','/api/onboarding/revoke');
 await a.getByRole('button',{name:'Refresh',exact:true}).click();await a.getByText('Complete or renew the accepted sample onboarding before promotion or reconciliation.',{exact:true}).waitFor();assert.equal(await a.getByRole('button',{name:'3. Run reconciliation',exact:true}).isDisabled(),true);
 await nav(a,'Reconciliation jobs');await a.getByText('Only one-time approved fixture jobs are allowed. No recurring schedule or automatic worker.',{exact:true}).waitFor();assert.equal(await a.getByRole('button',{name:'Queue reconciliation',exact:true}).isDisabled(),true);
 const cancelResult=a.waitForResponse(r=>new URL(r.url()).pathname==='/api/jobs/cancel'&&r.request().method()==='POST');
 await oldCard.getByRole('button',{name:'Cancel job',exact:true}).click();assert.equal((await cancelResult).status(),200);
 await a.getByText('Queued sample job cancelled.',{exact:true}).waitFor();
 assert.equal(portal.jobs.timeline(tenant,actor,old.id).events.at(-1).state,'cancelled');
 await act(a,'Process one due job','/api/jobs/tick');await a.getByText('failed',{exact:true}).first().waitFor();await a.getByText('Result: AUTHORIZATION REVOKED',{exact:true}).waitFor();
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('PASS: separate admin/customer browser approval, gated manual processing, one-time scoped jobs, revoked job denial and unscoped schedule denial.');
}finally{await browser.close();if(portal)await portal.close();rmSync(dir,{recursive:true,force:true})}
