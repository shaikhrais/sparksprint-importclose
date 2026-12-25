import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {renderPwaWorker} from '../pwa/policy.mjs';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url));
test('two separate install manifests and real HD PNG dimensions; no file/share/payment/background handlers',()=>{
 const manifests=['marketing','portal'].map(folder=>{
  const m=JSON.parse(read(folder+'/manifest.webmanifest').toString());
  assert.equal(m.start_url,'/');assert.equal(m.scope,'/');assert.equal(m.display,'standalone');assert.equal(m.icons.length,3);
  assert.deepEqual(m.icons.map(i=>[i.sizes,i.purpose]),[['192x192','any'],['512x512','any'],['512x512','maskable']]);
  for(const icon of m.icons){const size=Number(icon.sizes.split('x')[0]),bytes=read(folder+icon.src);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size)}
  const touch=read(folder+'/pwa-touch.png');assert.equal(touch.readUInt32BE(16),180);assert.equal(touch.readUInt32BE(20),180);
  assert.ok(!['file_handlers','share_target','protocol_handlers','serviceworker','related_applications'].some(k=>Object.hasOwn(m,k)));
  return m;
 });
 assert.notEqual(manifests[0].id,manifests[1].id);assert.notEqual(manifests[0].name,manifests[1].name);assert.ok(!read('marketing/pwa-icon-512.png').equals(read('portal/pwa-icon-512.png')));
 for(const kind of ['guides','dashboard']){const master=read('pwa/icon-'+kind+'-1024.png');assert.equal(master.readUInt32BE(16),1024);assert.equal(master.readUInt32BE(20),1024);assert.match(read('pwa/icon-'+kind+'.svg').toString(),/viewBox="0 0 512 512"/)}
});
test('dashboard worker is pinned exact deterministic root-only output with no cache storage',()=>{
 assert.equal(read('portal/sw.js').toString(),renderPwaWorker({title:'ImportClose sample workspace',routes:['/']}));
 assert.throws(()=>renderPwaWorker({title:'ImportClose trade guides',routes:['/','/api?x=1']}));
 assert.throws(()=>renderPwaWorker({title:'ImportClose trade guides',routes:['/','/api/']}));
 assert.throws(()=>renderPwaWorker({title:'ImportClose trade guides',routes:['/','/auth/']}));
 assert.throws(()=>renderPwaWorker({title:'ImportClose trade guides',routes:['/','/api/../private/']}));
 for(const source of [read('portal/sw.js').toString(),renderPwaWorker({title:'ImportClose trade guides',routes:['/','/document-register/']})])assert.doesNotMatch(source,/\bcaches\s*\.|indexedDB|localStorage|sessionStorage|importScripts|pushManager|\.sync\.register/);
});
test('worker handles only exact known navigation, no auth/API/uploads/payments/cross-origin or data caching',async()=>{
 const origin='https://guide.example',events=new Map();let offline=false,network=0;const live=new Response('verified live response',{status:200});
 const self={location:{origin},addEventListener:(name,fn)=>events.set(name,fn),skipWaiting:()=>Promise.resolve(),clients:{claim:()=>Promise.resolve()}};
 runInNewContext(renderPwaWorker({title:'ImportClose trade guides',routes:['/','/document-register/']}),{self,URL,Response,fetch:async(req,opt)=>{network++;assert.equal(opt.cache,'no-store');if(offline)throw Error('network');return live}});
 function run(path,opts={}){
  let result;events.get('fetch')({request:{url:new URL(path,origin).href,method:'GET',mode:'navigate',destination:'document',headers:new Headers(),...opts},respondWith:p=>result=p});
  return result;
 }
 const paths=['/api/dashboard','/auth/','/login/','/uploads/','/payment/','/other/','/?token=synthetic','https://other.example/'];
 for(const p of paths)assert.equal(run(p),undefined,p);
 for(const opts of [{method:'POST'},{method:'HEAD'},{mode:'cors'},{destination:'image'},{headers:new Headers({Authorization:'synthetic'})}])assert.equal(run('/',opts),undefined);
 assert.equal(network,0);
 assert.equal(await run('/'),live);assert.equal(network,1);
 offline=true;const r=await run('/document-register/');assert.equal(r.status,503);assert.match(r.headers.get('cache-control')??'',/no-store/);assert.match(r.headers.get('x-robots-tag')??'',/noindex/);assert.match(await r.text(),/Connection required/);assert.equal(network,2);
});
