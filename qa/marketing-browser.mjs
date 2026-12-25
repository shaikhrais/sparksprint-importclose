// Browser QA of the standalone guide collection; local assets only, no external traffic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,rmSync,existsSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)('playwright');
const temp=mkdtempSync(join(tmpdir(),'importclose-guides-')),path=join(temp,'site');
const build=spawnSync(process.execPath,['marketing/build.mjs',path],{encoding:'utf8',timeout:20000});assert.equal(build.status,0,build.stderr);
const contentType={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.xml':'application/xml','.txt':'text/plain','.js':'application/javascript; charset=utf-8','.webmanifest':'application/manifest+json'};
const server=createServer((req,res)=>{let name=resolve(path,'.'+new URL(req.url,'http://local').pathname);if(!name.startsWith(path+ '/')&&name!==path){res.writeHead(404);res.end();return}if(existsSync(name)&&statSync(name).isDirectory())name=join(name,'index.html');if(!existsSync(name)||!Object.hasOwn(contentType,extname(name))){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':contentType[extname(name)]});res.end(readFileSync(name))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
 for(const [w,h] of [[320,568],[390,844],[768,1024],[1440,960]]){
  const page=await browser.newPage({viewport:{width:w,height:h}});const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{if(new URL(r.request().url()).origin===base)return r.continue();external.push(r.request().url());return r.abort()});
  try{
   await page.goto(base);assert.equal(await page.locator('.article-card').count(),10);
   assert.equal(await page.locator('.industry-problem').count(),6);
   assert.equal(await page.locator('.problem-example').count(),6);
   assert.equal(await page.locator('.shipment-step').count(),4);
   const problems=await page.locator('.problem-services a').evaluateAll(els=>els.map(e=>e.getAttribute('href')));
   assert.equal(problems.length,10);assert.equal(new Set(problems).size,10);
   await page.locator('a[href="#industry-problems"]').click();
   assert.ok(await page.locator('#industry-problems').isVisible());
   for(const img of await page.locator('.industry-problem img').all())await img.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>[...document.querySelectorAll('.industry-problem img')].every(i=>i.complete&&i.naturalWidth>0));

   const links=await page.locator('.article-card h3 a').evaluateAll(els=>els.map(e=>e.getAttribute('href')));
   assert.equal(new Set(links).size,10);
   const knowledgeRoutes=['/procedures/','/document-register/','/client-data-checklist/','/import-procedure/','/export-procedure/','/monthly-reconciliation/','/secure-sharing/','/blog/','/blog/which-documents-should-an-importer-share/','/blog/why-shipment-quantities-do-not-match/'];
   const routes=['/', '/complete-process/',...links,...knowledgeRoutes,'/icons/'];
   assert.equal(new Set(routes).size,23);
   for(const route of routes){
    const resp=await page.goto(base+route);assert.equal(resp.status(),200,route);
    assert.equal(await page.locator('h1').count(),1,route);
    assert.equal(await page.locator('h1 > .ic-icon[aria-hidden=true]').count(),1,route);
    assert.equal(await page.locator('.toplinks a > .ic-icon').count(),6,route);
    assert.ok(await page.locator('svg.ic-icon').count()>=8,route);
    assert.equal(await page.locator('svg.ic-icon:not([aria-hidden=true])').count(),0);
    assert.equal(await page.locator('link[rel=apple-touch-icon]').count(),1);
    // Keep the decode requirement; identify the failing route/image rather than timing out silently.
    try{await page.waitForFunction(()=>[...document.querySelectorAll('img')].filter(x=>x.loading!=='lazy').every(x=>x.complete&&x.naturalWidth>0),undefined,{timeout:10000});}catch(error){
     const images=await page.locator('img:not([loading=lazy])').evaluateAll(els=>els.map(i=>({src:i.getAttribute('src'),complete:i.complete,naturalWidth:i.naturalWidth})));
     throw new Error('Image decode failed '+w+' '+route+' '+JSON.stringify(images),{cause:error});
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,w+' '+route);
    if(route!=='/'&&route!=='/blog/'&&route!=='/procedures/'&&route!=='/icons/')assert.ok(await page.locator('.article .cover img').isVisible());
    if(route==='/document-register/'){
     assert.equal(await page.locator('.public-table tbody tr').count(),41);
     assert.equal(await page.locator('.reference-detail').count(),10);
     assert.equal(await page.locator('.official-samples img').count(),2);
     assert.equal(await page.locator('.official-samples a[href$="#page=46"]').count(),1);
     assert.equal(await page.locator('.official-samples a[href$="#page=47"]').count(),1);
     for(const img of await page.locator('.official-samples img').all())await img.scrollIntoViewIfNeeded();
     await page.waitForFunction(()=>[...document.querySelectorAll('.official-samples img')].every(i=>i.complete&&i.naturalWidth===960));
     const d=page.locator('.reference-detail').first();await d.locator('summary').click();assert.ok(await d.evaluate(e=>e.open));
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    if(route==='/icons/'){
     const tiles=page.locator('[data-gallery-icon]');assert.equal(await tiles.count(),53);
     const keys=await tiles.evaluateAll(els=>els.map(e=>e.getAttribute('data-gallery-icon')));
     assert.equal(new Set(keys).size,53);
     assert.equal(await page.locator('.icon-tile .icon-preview > svg.ic-icon').count(),53);
     assert.equal(await page.locator('.brand-preview-grid img').count(),5);
     assert.equal(await page.locator('.gallery-offers .panel').count(),3);
     assert.ok(await page.getByText('© 2026 Spark Sprint Media Inc.',{exact:false}).isVisible());
     await page.locator('.gallery-tabs a[href="#licensing"]').click();
     assert.ok(await page.locator('#licensing').isVisible());
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    if(route==='/procedures/')assert.equal(await page.locator('.guide-card').count(),6);
    if(route==='/blog/')assert.equal(await page.locator('.guide-card').count(),2);
    if(route==='/client-data-checklist/')assert.equal(await page.locator('.public-table').first().locator('tbody tr').count(),7);
    assert.equal(await page.locator('input[type=file],form').count(),0,route);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log('PASS marketing '+w+'x'+h+' 23 pages, original official samples, primary images, no overflow or external requests');
  }finally{await page.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));rmSync(temp,{recursive:true,force:true})}
