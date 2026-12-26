// Actual same-context browser tabs and fixture runtime. No external routes, data or deployment.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createPortal} from '../src/portal.ts';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
let p;
try{
 p=createPortal(false);await new Promise((resolve,reject)=>{p.server.once('error',reject);p.server.listen(0,'127.0.0.1',resolve)});
 const base='http://127.0.0.1:'+p.server.address().port,external=[],errors=[];
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 // Prevent broadcast cleanup in this scenario: server binding must still block stale UI effects.
 await context.addInitScript(()=>Object.defineProperty(window,'BroadcastChannel',{value:undefined,configurable:true}));
 await context.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});
 const a=await context.newPage(),b=await context.newPage();for(const page of [a,b])page.on('pageerror',e=>errors.push(e.message));
 const open=async(page,persona)=>{await page.goto(base);await page.locator('#persona').selectOption(persona);await page.getByRole('button',{name:'Open workspace'}).click();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('switch').disabled)};
 const onboard=async page=>{await page.getByRole('button',{name:'Customer onboarding',exact:true}).click();await page.getByRole('button',{name:'Propose seven-day sample scope',exact:true}).waitFor()};
 await open(a,'admin-a');await onboard(a);assert.match(await a.locator('#tenant').textContent(),/Northline/);
 await open(b,'admin-b');await onboard(b);assert.match(await b.locator('#tenant').textContent(),/Maple Harbour/);
 assert.match(await a.locator('#tenant').textContent(),/Northline/);
 const rejected=a.waitForResponse(r=>new URL(r.url()).pathname==='/api/onboarding/propose'&&r.request().method()==='POST');
 await a.getByRole('button',{name:'Propose seven-day sample scope',exact:true}).click();
 assert.equal((await rejected).status(),401);await a.locator('#welcome').waitFor({state:'visible'});assert.equal(await a.locator('#content').textContent(),'');assert.equal(await a.locator('#tenant').textContent(),'');
 await b.getByRole('button',{name:'Refresh',exact:true}).click();await b.waitForFunction(()=>!document.getElementById('switch').disabled);await b.getByRole('button',{name:'Propose seven-day sample scope',exact:true}).waitFor();
 const accepted=b.waitForResponse(r=>new URL(r.url()).pathname==='/api/onboarding/propose'&&r.request().method()==='POST');
 await b.getByRole('button',{name:'Propose seven-day sample scope',exact:true}).click();assert.equal((await accepted).status(),200);await b.getByText('Awaiting explicit sample customer authorization.',{exact:true}).waitFor();
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await context.close();
 // Normal browsers additionally clear stale visible data immediately after another tab signs in.
 const signalContext=await browser.newContext();await signalContext.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});const x=await signalContext.newPage(),y=await signalContext.newPage();for(const page of [x,y])page.on('pageerror',e=>errors.push(e.message));
 await open(x,'admin-a');await open(y,'customer-b');await x.locator('#welcome').waitFor({state:'visible'});assert.equal(await x.locator('#content').textContent(),'');assert.match(await y.locator('#tenant').textContent(),/Maple Harbour/);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);await signalContext.close();
 console.log('PASS: same-origin shared-cookie stale browser mutation blocked even without broadcast, legitimate active tenant mutation accepted, normal broadcast clears stale workspace, no external traffic.');
}finally{await browser.close();if(p)await p.close()}
