// Build actual standalone guide & hosted synthetic dashboard with local-only Chromium.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,existsSync,statSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)('playwright');
const explicit=process.argv[2],root=explicit?resolve(explicit):mkdtempSync(join(tmpdir(),'importclose-pwa-'));
if(explicit)mkdirSync(root,{recursive:false});
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.xml':'application/xml','.txt':'text/plain'};
const servers=[];
function start(name,command){
 const path=join(root,name),build=spawnSync(process.execPath,[command,path],{encoding:'utf8',timeout:120000});
 assert.equal(build.status,0,build.stderr);const csp=readFileSync(join(path,'_headers'),'utf8').split('\n').find(line=>line.includes('Content-Security-Policy:')).split(': ').slice(1).join(': ').trim();
 const server=createServer((req,res)=>{
  const u=new URL(req.url,'http://local');if(!['GET','HEAD'].includes(req.method)||u.search){res.writeHead(404);res.end();return}
  let file=resolve(path,'.'+u.pathname);if(!file.startsWith(path+'/')&&file!==path){res.writeHead(404);res.end();return}
  if(existsSync(file)&&statSync(file).isDirectory())file=join(file,'index.html');
  if(!existsSync(file)||!Object.hasOwn(types,extname(file))){res.writeHead(404);res.end();return}
  res.writeHead(200,{'Content-Type':types[extname(file)],'Content-Security-Policy':csp,'Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:readFileSync(file));
 });
 servers.push(server);return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({base:'http://127.0.0.1:'+server.address().port,path})));
}
let browser;
try{
 const apps=[['guides',await start('guides','marketing/build.mjs')],['dashboard',await start('dashboard','qa/build-static-preview.mjs')]];
 browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 for(const [kind,app] of apps){
  for(const [width,height] of [[1440,960],[390,844]]){
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'allow',isMobile:width<500,hasTouch:width<500});
   const external=[];await context.route('**/*',route=>{if(new URL(route.request().url()).origin===app.base)return route.continue();external.push(route.request().url());route.abort()});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    const response=await page.goto(app.base);assert.equal(response.status(),200);
    const manifestResponse=await context.request.get(app.base+'/manifest.webmanifest');assert.equal(manifestResponse.status(),200);assert.match(manifestResponse.headers()['content-type'],/application\/manifest\+json/);
    const manifest=await manifestResponse.json();assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');
    assert.equal(await page.locator('link[rel=manifest]').count(),1);
    assert.equal(await page.locator('link[rel=apple-touch-icon]').getAttribute('href'),'/pwa-touch.png');
    for(const icon of manifest.icons){const r=await context.request.get(app.base+icon.src);assert.equal(r.status(),200);const b=await r.body(),n=Number(icon.sizes.split('x')[0]);assert.equal(b.readUInt32BE(16),n);assert.equal(b.readUInt32BE(20),n)}
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js'),undefined,{timeout:15000});
    const reg=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {scope:r.scope,active:r.active.state}});
    assert.equal(reg.scope,app.base+'/');assert.equal(reg.active,'activated');
    // Optional Chromium native installability diagnostic: record, do not force install.
    const cdp=await context.newCDPSession(page);
    try{const info=await cdp.send('Page.getAppManifest');assert.ok(info.url?.endsWith('/manifest.webmanifest'));assert.equal(info.errors.filter(e=>e.critical===1).length,0);const check=await cdp.send('Page.getInstallabilityErrors');console.log('Chromium installability diagnostics',kind,width,JSON.stringify(check.installabilityErrors));assert.ok(!check.installabilityErrors.some(e=>/manifest|icon|start-url|display/i.test(e.errorId)),JSON.stringify(check.installabilityErrors));}finally{await cdp.detach()}
    const again=await page.reload();assert.equal(again.status(),200);
    if(kind==='guides'){assert.equal(await page.locator('.article-card').count(),10);assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://sparksprint-importclose-guides.pages.dev/')}
    else{await page.getByText('CAD 23,110.00',{exact:true}).waitFor();assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/noindex/);assert.match(await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content'),/connect-src 'none'/)}
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
    await context.setOffline(true);
    const fallback=await page.goto(app.base+(kind==='guides'?'/document-register/':'/'));assert.equal(fallback.status(),503);assert.match(fallback.headers()['cache-control'],/no-store/);assert.match(fallback.headers()['x-robots-tag'],/noindex/);
    assert.equal(await page.locator('h1').innerText(),'Connection required');assert.ok(!(await page.locator('body').innerText()).includes('23,110.00'));assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
    let privateResponse=null;try{privateResponse=await page.goto(app.base+'/api/private-sentinel')}catch{}
    assert.equal(privateResponse,null,'unapproved offline route must not receive app fallback');
    await context.setOffline(false);await page.goto(app.base);assert.deepEqual(await page.evaluate(()=>caches.keys()),[]);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('PASS',kind,width+'x'+height,'manifest PNGs, controlled worker, online page, offline no record/cache, private path bypass');
   }finally{await context.close()}
  }
 }
}finally{await browser?.close();for(const server of servers)await new Promise(r=>server.close(r));if(!explicit)rmSync(root,{recursive:true,force:true})}
