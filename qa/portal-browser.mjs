// Optional browser QA, using locally installed Playwright/Chromium. No installation or network.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import {createPortal} from '../src/portal.ts';
const p=createPortal(false);await new Promise(resolve=>p.server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+p.server.address().port;
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const errors=[];const desktop=await browser.newPage({viewport:{width:1440,height:960}});desktop.on('pageerror',e=>errors.push(e.message));
const open=async(page,persona)=>{await page.locator('#persona').selectOption(persona);await page.getByRole('button',{name:'Open workspace'}).click();await page.locator('#workspace').waitFor({state:'visible'});};
async function waitStatus(page,txt){await page.waitForFunction(t=>document.getElementById('status').textContent.includes(t),txt)}
try{
 await desktop.goto(base);await open(desktop,'admin-a');await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();
 await desktop.getByRole('button',{name:'1. Stage 16 sample files'}).click();await waitStatus(desktop,'Sample workflow step completed');
 await desktop.getByRole('button',{name:'2. Approve mappings & promote'}).click();await waitStatus(desktop,'Sample workflow step completed');
 await desktop.getByRole('button',{name:'3. Run reconciliation'}).click();await waitStatus(desktop,'Sample workflow step completed');
 await desktop.getByRole('button',{name:'Overview',exact:true}).click();await desktop.getByText('CAD 23,110.00',{exact:true}).waitFor();
 assert.equal(await desktop.locator('.layer-row').count(),10);
 await desktop.screenshot({path:'/tmp/importclose-admin-desktop.png',fullPage:true});
 await desktop.getByRole('button',{name:'Review queue',exact:true}).click();await desktop.getByRole('button',{name:'View evidence'}).first().click();await desktop.getByRole('button',{name:'Load normalized source rows'}).click();await desktop.getByRole('button',{name:'Load normalized source rows'}).waitFor({state:'visible'});await desktop.waitForFunction(()=>document.querySelector('#detail button[disabled]')!==null);
 await desktop.getByRole('button',{name:'Reviewed (sample)',exact:true}).click();await waitStatus(desktop,'Review event recorded');await desktop.getByText('Reviewed (sample)',{exact:true}).waitFor();
 await open(desktop,'customer-a');await desktop.getByRole('button',{name:'Review queue',exact:true}).click();await desktop.getByText('Reviewed (sample)',{exact:true}).waitFor();await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();assert.equal(await desktop.getByRole('button',{name:'1. Stage 16 sample files'}).count(),0);
 await open(desktop,'admin-b');await desktop.getByRole('button',{name:'Data workflow',exact:true}).click();await desktop.getByRole('button',{name:'1. Stage 16 sample files'}).click();await waitStatus(desktop,'Sample workflow step completed');await desktop.getByRole('button',{name:'2. Approve mappings & promote'}).click();await waitStatus(desktop,'Sample workflow step completed');await desktop.getByRole('button',{name:'3. Run reconciliation'}).click();await waitStatus(desktop,'Sample workflow step completed');
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1});mobile.on('pageerror',e=>errors.push(e.message));await mobile.goto(base);await open(mobile,'customer-b');await mobile.getByText('CAD 16,560.00',{exact:true}).waitFor();assert.equal(await mobile.locator('.layer-row').count(),10);
 assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);await mobile.screenshot({path:'/tmp/importclose-customer-mobile.png',fullPage:true});await mobile.getByRole('button',{name:'Landed cost',exact:true}).click();await mobile.getByText('CAD 33.12',{exact:true}).waitFor();assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(errors,[]);
 console.log('Desktop admin full stage/promote/reconcile/evidence/review; customer read-only review; second tenant clean mobile, cost view and no overflow: PASS');
}finally{await browser.close();await p.close()}
