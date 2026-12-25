// Actual Chromium QA of the generated isolated static bundle. No external URLs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)('playwright');
const temp=mkdtempSync(join(tmpdir(),'importclose-static-'));
const path=join(temp,'preview');
const built=spawnSync(process.execPath,['qa/build-static-preview.mjs',path],{encoding:'utf8',timeout:120000});
assert.equal(built.status,0,built.stderr);
const assets=new Set(readdirSync(path));
const header=readFileSync(join(path,'_headers'),'utf8').split('\n').find(s=>s.includes('Content-Security-Policy:')).trim().split(': ').slice(1).join(': ');
const server=createServer((req,res)=>{
 const name=req.url==='/'?'index.html':req.url?.slice(1);if(!assets.has(name)||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':name.endsWith('.png')?'image/png':name.endsWith('.webp')?'image/webp':name.endsWith('.jpg')?'image/jpeg':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.ico')?'image/x-icon':name.endsWith('.js')?'application/javascript; charset=utf-8':name.endsWith('.webmanifest')?'application/manifest+json':'text/html; charset=utf-8','Content-Security-Policy':header});
 res.end(readFileSync(join(path,name)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const errors=[],external=[];
const sizes=[[320,568],[360,800],[390,844],[414,896],[600,960],[768,1024],[820,1180],[1024,768],[1280,800],[1440,960],[1920,1080]];
const views=['Overview','Master service dashboard','Trade knowledge bank','Evidence requests','Operations and activity','Customer onboarding','Service layers','Review queue','Exception tasks','Review reports','Reconciliation jobs','Document verification','Landed cost','Integrations','Data workflow'];
const ready=async page=>page.waitForFunction(()=>document.querySelector('#workspace')&&!document.querySelector('#workspace').hidden&&!document.querySelector('#switch').disabled);
const noOverflow=async(page,label)=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'horizontal overflow '+label)};
const headings={'Trade knowledge bank':'Canadian document and code library','Master service dashboard':'Choose a service or combination','Overview':'Import reconciliation process','Evidence requests':'Evidence requests','Operations and activity':'Recent activity','Customer onboarding':'Controlled sample onboarding','Service layers':'Service-layer coverage','Review queue':'Review queue','Exception tasks':'Exception management','Review reports':'Review reports','Reconciliation jobs':'Reconciliation jobs','Document verification':'Document verification','Landed cost':null,'Integrations':'Five provider families','Data workflow':'Source-to-report workflow'};
const nav=async(page,label)=>{const menu=page.locator('#nav-toggle'),nav=page.locator('#nav');if(await menu.isVisible()&&!await nav.isVisible())await menu.click();await nav.getByRole('button',{name:label,exact:true}).click();if(await menu.isVisible()){assert.equal(await nav.isVisible(),false);assert.equal(await menu.getAttribute('aria-expanded'),'false');}if(headings[label])await page.getByRole('heading',{name:headings[label],exact:true}).waitFor();else await page.getByText('Per accepted unit',{exact:true}).first().waitFor();await page.waitForFunction(()=>!document.querySelector('#content').textContent.includes('Loading sample'));};
try{
 for(const [width,height] of sizes){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:width<=600,hasTouch:width<=850});
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>{if(new URL(route.request().url()).origin===base)return route.continue();external.push(route.request().url());return route.abort()});
  try{
   await page.goto(base);await ready(page);await page.getByText('CAD 23,110.00',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.port-art')?.naturalWidth===900);
   await page.waitForFunction(()=>[...document.querySelectorAll('#nav button')].every(b=>b.querySelector(':scope > .ic-icon')));
   assert.equal(await page.locator('.overview-metrics .metric > span > .ic-icon').count(),4);
   assert.equal(await page.locator('link[rel=apple-touch-icon]').count(),1);
   // The previous dashboard buried the review queue below a large illustration and horizontal mobile navigation.
   assert.equal(await page.locator('.priority-item').count(),5);
   const layout=await page.evaluate(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect();return {priority:rect('.priority-panel').top,workflow:rect('.workflow-panel').top,art:rect('.port-art').height,chart:rect('.sankey-canvas').height,metrics:rect('.overview-metrics').bottom,nav:document.querySelector('#nav-toggle').getBoundingClientRect().width}});
   assert.ok(layout.priority<layout.workflow&&layout.priority>=layout.metrics-1,'priority review must precede workflow and follow metrics');
   assert.ok(layout.art<=104&&layout.chart<=132,'art and cost chart must fit compact overview');
   const rows=await page.locator('.overview-metrics .metric').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().top)));
   assert.equal(rows.filter(y=>y===rows[0]).length,width>=851?4:2,'compact KPI row density');
   const layers=await page.locator('.layer-row').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().top)));
   assert.equal(layers.filter(y=>y===layers[0]).length,width>=851?4:2,'compact service tile row density');
   await page.locator('.step').first().click();await page.getByText('Bundled CSV sources are staged before normalization.',{exact:true}).waitFor();

   await noOverflow(page,width+'x'+height+' initial dashboard');
   if(width<=850){assert.ok(layout.nav>=42);assert.equal(await page.locator('#nav').isVisible(),false)}
   await page.locator('.priority-panel').getByRole('button',{name:/View evidence:/}).first().click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
   const flow=page.locator('.cost-panel');await flow.getByRole('button',{name:'goods · CAD 20,000.00'}).click();await flow.getByText(/86.5% of included cost/).waitFor();
   await page.locator('.cost-panel').getByRole('button',{name:'All included costs'}).click();
   await flow.getByRole('button',{name:'Breakdown',exact:true}).click();await page.locator('.cost-distribution').waitFor();assert.equal(await page.locator('.sankey-canvas').isVisible(),false);
   await flow.getByRole('button',{name:'Flow',exact:true}).click();await page.locator('.sankey-canvas').waitFor();
   await page.locator('.layer-row').getByRole('button',{name:'Document verification',exact:true}).click();
   assert.equal(await page.locator('#service-documents').evaluate(el=>el.classList.contains('service-selected')),true);
   assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Document verification');
   await nav(page,'Overview');
   for(const view of views){
    await nav(page,view);
    assert.ok(await page.locator('#content .ic-icon').count()>0,view);
    assert.equal(await page.locator('#content .ic-icon:not([aria-hidden=true])').count(),0,view);
    if(view==='Master service dashboard'){
     assert.equal(await page.locator('.planner-service').count(),10);
     assert.equal(new Set(await page.locator('.planner-service strong > .ic-icon').evaluateAll(x=>x.map(v=>v.getAttribute('data-icon')))).size,10);
     await page.getByRole('button',{name:/Document & purchase control/}).click();await page.getByText('3 of 10 services selected',{exact:true}).waitFor();
     await page.getByRole('button',{name:'Clear selection'}).click();await page.getByText('0 of 10 services selected',{exact:true}).waitFor();
     await page.getByLabel('Select Warehouse reconciliation',{exact:true}).check();await page.getByText('1 of 10 services selected',{exact:true}).waitFor();
     assert.equal(await page.locator('.planner-detail[open]').count(),1);await page.getByLabel('Illustrative monthly shipments').fill('30');await page.getByText('5 h',{exact:true}).waitFor();
     await page.getByRole('button',{name:'Export from Canada',exact:true}).click();await page.getByText(/No time-savings estimate yet/).waitFor();assert.equal(await page.locator('.planner-estimates').count(),0);
     assert.ok((await page.locator('.planner-docs').textContent()).includes('CERS'));
     await page.getByRole('button',{name:'Import into Canada',exact:true}).click();await page.getByRole('button',{name:/Full import close/}).click();await page.getByText('10 of 10 services selected',{exact:true}).waitFor();
    }
    if(view==='Trade knowledge bank'){
     assert.equal(await page.locator('.kb-card').count(),41);
     await page.getByRole('button',{name:'Open master document register'}).click();
     await page.getByRole('heading',{name:'Master document register',exact:true}).waitFor();
     assert.equal(await page.locator('.kb-master-table tbody tr').count(),41);
     assert.equal(await page.locator('.kb-master-group').count(),8);
     await page.getByLabel('Search master document register').fill('GRN');
     assert.equal(await page.locator('.kb-master-table tbody tr').count(),1);
     assert.ok((await page.locator('.kb-master-table tbody tr').textContent()).includes('Goods receipt'));
     await page.getByRole('button',{name:'Reset master filters'}).click();
     await page.getByLabel('Master document status').selectOption('Legacy');
     assert.equal(await page.locator('.kb-master-table tbody tr').count(),4);
     await page.getByRole('button',{name:'Reset master filters'}).click();
     assert.equal(await page.locator('.kb-master-table tbody tr').count(),41);
     await noOverflow(page,width+'x'+height+' master document register');
     await page.getByRole('button',{name:'Back to trade knowledge bank'}).click();
     assert.equal(await page.locator('.kb-card').count(),41);
     await page.getByLabel('Search document register').fill('BSF864');assert.ok(await page.locator('.kb-card').count()>0);await page.getByRole('heading',{name:'CARM Commercial Accounting Declaration — other types'}).waitFor();
     await page.getByRole('button',{name:'Reset filters'}).click();await page.getByLabel('Document status').selectOption('Legacy');assert.equal(await page.locator('.kb-card').count(),4);
     await page.getByRole('button',{name:'Reset filters'}).click();await page.getByText('CAD field maps and official CBSA examples',{exact:true}).click();
     for(const img of await page.locator('.trade-kb img').all())await img.scrollIntoViewIfNeeded();await page.waitForFunction(()=>[...document.querySelectorAll('.trade-kb img')].every(i=>i.complete&&i.naturalWidth===960));assert.equal(await page.locator('.trade-kb a[href$="#page=46"]').count()>0,true);assert.equal(await page.locator('.trade-kb a[href$="#page=47"]').count()>0,true);
     await page.getByText('CAD field maps and official CBSA examples',{exact:true}).click();
     await page.getByLabel('Search document register').fill('CI1');await page.locator('.kb-card').first().getByText('View field layout and source').click();
     assert.ok(await page.locator('.kb-card .kb-paper-fields').first().isVisible());await page.getByRole('button',{name:'Reset filters'}).click();
    }
    if(view==='Service layers'){
     assert.equal(await page.locator('.service-card').count(),10);
     assert.equal(new Set(await page.locator('.service-card h3 > .ic-icon').evaluateAll(x=>x.map(v=>v.getAttribute('data-icon')))).size,10);
     assert.equal(await page.locator('.service-group').count(),3);
     if(width>=1280){const tops=await page.locator('.service-card').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().top)));assert.equal(tops.filter(t=>t===tops[0]).length,4);}
     await page.locator('.service-group').first().click();await page.getByText('3 of 10 services',{exact:true}).waitFor();assert.equal(await page.locator('.service-card:visible').count(),3);
     await page.getByRole('button',{name:'All services',exact:true}).click();assert.equal(await page.locator('.service-card:visible').count(),10);
     await page.locator('#service-purchase summary').click();assert.equal(await page.locator('#service-purchase details').evaluate(n=>n.open),true);
     await page.waitForFunction(()=>[...document.querySelectorAll('.service-art')].every(img=>img.naturalWidth===900));
     assert.equal(await page.locator('#page-title').textContent(),'Service layers · Northline Imports');
     assert.equal(await page.locator('#service-documents').getByRole('button',{name:'Open document verification'}).count(),1);
     await page.locator('#service-documents').getByRole('button',{name:'Open document verification'}).click();
     await page.getByLabel('Choose sample document').waitFor();
     await nav(page,'Service layers');
     await page.locator('#service-purchase').getByRole('button',{name:'View 1 candidate'}).click();
     assert.equal(await page.getByLabel('Filter service layer').inputValue(),'purchase');
     await page.getByText('1 matching review candidates',{exact:true}).waitFor();
     await page.getByRole('button',{name:'Clear filters'}).click();
     await page.getByText('9 matching review candidates',{exact:true}).waitFor();
     if(width<=600){assert.ok(await page.locator('.candidate-table-wrap').evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.equal(await page.locator('.candidate-table-wrap tbody tr').first().getByRole('button',{name:'View evidence'}).evaluate(b=>b.getBoundingClientRect().height>=44),true)}
     await nav(page,'Service layers');
    }
    if(view==='Document verification'){await page.getByLabel('Choose sample document').waitFor();await page.waitForFunction(()=>document.querySelector('.sample-scan')?.naturalWidth===1600);assert.ok(await page.locator('.preview-field').count()>0);await page.getByRole('button',{name:'Stacked comparison'}).click();assert.equal(await page.locator('.ocr-split').evaluate(n=>n.classList.contains('ocr-stacked')),true);await page.getByRole('button',{name:'Responsive comparison'}).click();assert.equal(await page.locator('.section-art').evaluate(img=>img.getBoundingClientRect().bottom<=img.closest('.panel').getBoundingClientRect().bottom),true,'document artwork must remain within its panel');}
    if(view==='Integrations'){await page.locator('.integration-card').last().waitFor();assert.equal(await page.locator('.integration-card').count(),5);await page.waitForFunction(()=>document.querySelector('.support-art')?.naturalWidth===900)}
    if(view==='Data workflow'){await page.getByLabel('Select a sample source dataset').waitFor();assert.equal(await page.locator('.sample-drop-zone').count(),1);}
    if(view==='Exception tasks'){await page.locator('.kanban-lane').first().waitFor();await page.getByLabel('Filter exception tasks').selectOption('state:open');assert.equal(await page.locator('.kanban-lane').count(),1);}
    if(view==='Operations and activity'){await page.locator('.audit-timeline').waitFor();await page.locator('.audit-timeline summary').first().click();assert.equal(await page.locator('.audit-timeline details').first().evaluate(n=>n.open),true);}
    if(view==='Review queue'){await page.getByLabel('Filter candidate priority').selectOption('high');assert.ok(await page.locator('.candidate-table-wrap tbody tr').count()>0);await page.getByLabel('Filter review status').selectOption('reviewed');assert.equal(await page.locator('.candidate-table-wrap tbody tr').count(),1);await page.getByRole('button',{name:'Clear filters'}).click();await page.getByLabel('Search sample candidates').fill('freight');assert.ok((await page.locator('.table-wrap tbody tr').count())>0);await page.getByLabel('Search sample candidates').fill('no-such-candidate');await page.getByText('0 matching review candidates',{exact:true}).waitFor();await page.getByRole('button',{name:'Clear filters'}).click();await page.getByText('9 matching review candidates',{exact:true}).waitFor();}
    await noOverflow(page,width+'x'+height+' admin '+view);
   }
   // Both roles; customer has no raw scans or stage/reset actions.
   await page.locator('#persona').selectOption('customer-b');await page.locator('#switch').click();await ready(page);await page.getByText('CAD 16,560.00',{exact:true}).waitFor();
   for(const view of views.filter(v=>v!=='Reconciliation jobs')){await nav(page,view);if(view==='Integrations')await page.locator('.integration-card').last().waitFor();if(view==='Document verification')assert.equal(await page.locator('.sample-scan').count(),0);await noOverflow(page,width+'x'+height+' customer '+view)}
   assert.equal(await page.locator('.sample-drop-zone').count(),0);
   if(width<=850){const menu=page.locator('#nav-toggle');assert.equal(await page.locator('#nav').isVisible(),false);await menu.click();assert.equal(await page.locator('#nav').isVisible(),true);await page.keyboard.press('Escape');assert.equal(await page.locator('#nav').isVisible(),false);assert.equal(await menu.getAttribute('aria-expanded'),'false')}
   console.log('PASS static admin/customer '+width+'x'+height+' all navigation, component checks and no page overflow');
  }finally{await page.close()}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS '+sizes.length+' viewport sizes, 27 role/page combinations each; no external requests or browser errors.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));rmSync(temp,{recursive:true,force:true})}
