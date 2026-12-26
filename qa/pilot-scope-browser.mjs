import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createPortal} from '../src/portal.ts';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let p;
try{
 p=createPortal(false);await new Promise((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
 const base='http://127.0.0.1:'+p.server.address().port,external=[],errors=[];
 async function open(persona,width=1280){
  const page=await browser.newPage({viewport:{width,height:900}});page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});
  await page.goto(base);await page.locator('#persona').selectOption(persona);await page.getByRole('button',{name:'Open workspace'}).click();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('switch').disabled);
  if(width<768)await page.locator('#nav-toggle').click();await page.getByRole('button',{name:'Master service dashboard',exact:true}).click();await page.getByRole('heading',{name:'Sample service scope and quote',exact:true}).waitFor();return page;
 }
 const customer=await open('customer-a',390);await customer.getByRole('button',{name:'Clear selection',exact:true}).click();
 await customer.getByRole('checkbox',{name:'Select Supplier management',exact:true}).check();
 await customer.getByRole('button',{name:'Export from Canada',exact:true}).click();
 const request=customer.getByRole('button',{name:'Request sample import scope',exact:true});await request.waitFor();assert.equal(await request.isDisabled(),true);
 await customer.getByRole('button',{name:'Import into Canada',exact:true}).click();assert.equal(await request.isDisabled(),true);
 await customer.getByLabel(/I reviewed the selected import checks/).check();
 const reply=customer.waitForResponse(r=>new URL(r.url()).pathname==='/api/pilot-scope/request'&&r.request().method()==='POST');
 await request.click();assert.equal((await reply).status(),200);await customer.getByText('requested',{exact:true}).first().waitFor();
 const admin=await open('admin-a');await admin.getByRole('button',{name:'Draft sample quote',exact:true}).waitFor();
 await admin.getByRole('spinbutton',{name:'Sample setup fee CAD',exact:true}).fill('250');await admin.getByRole('spinbutton',{name:'Sample monthly fee CAD',exact:true}).fill('100');
 await admin.getByLabel(/I reviewed these fictional fee amounts/).check();
 const quoted=admin.waitForResponse(r=>new URL(r.url()).pathname==='/api/pilot-scope/draft-quote'&&r.request().method()==='POST');
 await admin.getByRole('button',{name:'Draft sample quote',exact:true}).click();assert.equal((await quoted).status(),200);await admin.getByText('CAD 250.00',{exact:true}).first().waitFor();
 await customer.getByRole('button',{name:'Refresh',exact:true}).click();const ack=customer.getByRole('button',{name:'Acknowledge sample quote receipt',exact:true});await ack.waitFor();assert.equal(await ack.isDisabled(),true);await customer.getByLabel(/I acknowledge receipt of this fictional quote only/).check();
 const acknowledged=customer.waitForResponse(r=>new URL(r.url()).pathname==='/api/pilot-scope/acknowledge'&&r.request().method()==='POST');
 await ack.click();assert.equal((await acknowledged).status(),200);const intake=customer.getByRole('button',{name:'Open separate sample onboarding',exact:true});await intake.waitFor();
 const second=await open('customer-b');await second.getByRole('button',{name:'Request sample import scope',exact:true}).waitFor();assert.equal(await second.getByText('CAD 250.00',{exact:true}).count(),0);
 assert.equal(await customer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);await intake.click();await customer.getByText('Awaiting an admin proposal.',{exact:true}).waitFor();
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('PASS: tenant-scoped fictional customer scope, admin quote draft, receipt-only acknowledgment, independent onboarding and mobile browser workflow.');
}finally{await browser.close();if(p)await p.close()}
