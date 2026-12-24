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
const contentType={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.xml':'application/xml','.txt':'text/plain'};
const server=createServer((req,res)=>{let name=resolve(path,'.'+new URL(req.url,'http://local').pathname);if(!name.startsWith(path+ '/')&&name!==path){res.writeHead(404);res.end();return}if(existsSync(name)&&statSync(name).isDirectory())name=join(name,'index.html');if(!existsSync(name)||!Object.hasOwn(contentType,extname(name))){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':contentType[extname(name)]});res.end(readFileSync(name))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
 for(const [w,h] of [[320,568],[390,844],[768,1024],[1440,960]]){
  const page=await browser.newPage({viewport:{width:w,height:h}});const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{if(new URL(r.request().url()).origin===base)return r.continue();external.push(r.request().url());return r.abort()});
  try{
   await page.goto(base);assert.equal(await page.locator('.article-card').count(),10);
   const links=await page.locator('.article-card h3 a').evaluateAll(els=>els.map(e=>e.getAttribute('href')));
   assert.equal(new Set(links).size,10);
   for(const route of ['/', '/complete-process/',...links]){
    const resp=await page.goto(base+route);assert.equal(resp.status(),200,route);
    assert.equal(await page.locator('h1').count(),1,route);
    await page.waitForFunction(()=>[...document.querySelectorAll('img')].filter(x=>x.loading!=='lazy').every(x=>x.complete&&x.naturalWidth>0));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,w+' '+route);
    if(route!=='/')assert.ok(await page.locator('.article .cover img').isVisible());
   }
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log('PASS marketing '+w+'x'+h+' 12 pages, primary images, no overflow or external requests');
  }finally{await page.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));rmSync(temp,{recursive:true,force:true})}
