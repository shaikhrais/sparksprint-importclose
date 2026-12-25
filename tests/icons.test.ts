import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const {IC_GLYPHS,IC_ROUTES,IC_SERVICE,IC_VIEW,icMarkup,icName}=runInNewContext(read('portal/icons.js')+'\n({IC_GLYPHS,IC_ROUTES,IC_SERVICE,IC_VIEW,icMarkup,icName})');
test('Original icon registry gives each service and dashboard navigation its own visual identifier',()=>{
 assert.ok(Object.keys(IC_GLYPHS).length>=45);
 assert.equal(new Set(Object.values(IC_SERVICE)).size,10);
 assert.ok(Object.values(IC_VIEW).every(k=>Object.hasOwn(IC_GLYPHS,k)));
 assert.ok(Object.values(IC_ROUTES).every(k=>Object.hasOwn(IC_GLYPHS,k)));
 for(const [label,key] of Object.entries(IC_SERVICE))assert.equal(icName(label),key);
 assert.equal(icName('View evidence'), 'evidence');
 assert.equal(icName('Refresh report'),'refresh');
 assert.equal(icName('Secure sharing'), 'secure');
 assert.equal(icName('Anything','/export-procedure/'),'export');
});
test('All generated SVG pictograms are decorative, local, and restricted to fixed geometry',()=>{
 for(const key of Object.keys(IC_GLYPHS)){
  const svg=icMarkup(key);assert.match(svg,/aria-hidden="true" focusable="false"/);
  assert.match(svg,/viewBox="0 0 24 24"/);
  assert.ok(!/<(?:script|image|use|foreignObject)\b|\bon\w+=|\bhref=/i.test(svg));assert.ok(svg.includes('data-icon="'+key+'"'));
 }
 assert.equal(icMarkup('"><script>bad</script>'),icMarkup('info'));
});
test('Favicon variants carry actual PNG/ICO signatures and correct sizes',()=>{
 for(const [filename,size] of [['favicon-32.png',32],['apple-touch-icon.png',180]] as const){
  const bytes=readFileSync(new URL('../portal/'+filename,import.meta.url));
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
 }
 const ico=readFileSync(new URL('../portal/favicon.ico',import.meta.url));
 assert.equal(ico.readUInt16LE(2),1);assert.equal(ico.readUInt16LE(4),3);
 assert.match(read('portal/favicon.svg'),/viewBox="0 0 64 64"/);
});
test('All public pages contain accessible icons, local favicons, one PWA registration script and no forms',()=>{
 const t=mkdtempSync(join(tmpdir(),'ic-icons-')),out=join(t,'site');
 try{
  const r=spawnSync(process.execPath,['marketing/build.mjs',out],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const htmlFiles=readdirSync(out,{recursive:true}).filter(f=>String(f).endsWith('index.html'));assert.equal(htmlFiles.length,23);
  for(const f of htmlFiles){
   const html=readFileSync(join(out,String(f)),'utf8');
   assert.match(html,/<h1><svg class="ic-icon/);
   assert.ok((html.match(/data-icon=/g)||[]).length>=8);
   assert.match(html,/href="\/favicon\.svg"/);
   assert.match(html,/href="\/pwa-touch\.png"/);
   assert.deepEqual(html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi),['<script src="/pwa-register.js" defer></script>']);assert.ok(!/<form\b/i.test(html));assert.match(html,/<link rel="manifest" href="\/manifest\.webmanifest">/);
  }
  const gallery=readFileSync(join(out,"icons/index.html"),"utf8");
  const keys=[...gallery.matchAll(/data-gallery-icon="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(keys.length,53);assert.deepEqual([...keys].sort(),Object.keys(IC_GLYPHS).sort());
  for(const key of keys)assert.ok(gallery.includes(icMarkup(key)));
  assert.match(gallery,/© 2026 Spark Sprint Media Inc\./);assert.match(gallery,/AI-assisted/);assert.match(gallery,/not a government copyright registration/);
  assert.match(gallery,/not active offers/);assert.match(gallery,/Brand assets are excluded/);
  assert.equal((gallery.match(/class="brand-preview-grid"/g)||[]).length,1);
  const home=readFileSync(join(out,"index.html"),"utf8");assert.match(home,/href="\/icons\/"/);
  assert.match(home,/Find shipment discrepancies before they become costly problems/);
  assert.equal((home.match(/class="industry-problem"/g)||[]).length,6);
  assert.equal((home.match(/class="shipment-step"/g)||[]).length,4);
  assert.equal((home.match(/class="problem-example"/g)||[]).length,6);
  const problemLinks=[...home.matchAll(/<div class="problem-services">([\s\S]*?)<\/div>/g)].flatMap(m=>[...m[1].matchAll(/href="(\/[^"]+\/)"/g)].map(x=>x[1]));
  assert.equal(new Set(problemLinks).size,10);
  assert.equal(problemLinks.length,10);
  assert.match(home,/not confirmed overbilling/);assert.match(home,/not final valuation/);

  assert.match(readFileSync(join(out,"sitemap.xml"),"utf8"),/https:\/\/sparksprint-importclose-guides\.pages\.dev\/icons\//);
 }finally{rmSync(t,{recursive:true,force:true})}
});

// Public content is verified in the source checkout, not the runtime-only candidate.
test('Public CAD field-map assets and original official PDF references remain in the guide build',()=>{
 for(const source of [read('marketing/knowledge-pages.mjs'),read('marketing/build.mjs')]){
  assert.doesNotMatch(source,/cad-official-sample-/);
  for(const name of ['cad-field-map-overview.svg','cad-field-map-lines.svg'])assert.ok(source.includes(name),name);
 }
 assert.ok(read('marketing/knowledge-pages.mjs').includes('#page=47'));
});
