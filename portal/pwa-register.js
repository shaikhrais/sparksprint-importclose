/* PWA metadata only. No tracking, data access, notification or upload. */
(()=>{
 if(!window.isSecureContext)return;
 const controls=document.getElementById('pwa-install-controls'),button=document.getElementById('pwa-install'),status=document.getElementById('pwa-install-status');
 let deferred=null;
 if(controls&&button&&status){
  window.addEventListener('beforeinstallprompt',event=>{
   if(typeof event.prompt!=='function')return;
   event.preventDefault();deferred=event;controls.hidden=false;button.hidden=false;status.textContent='';
  });
  button.addEventListener('click',async()=>{
   const pending=deferred;if(!pending)return;deferred=null;button.disabled=true;
   try{
    await pending.prompt();const choice=await pending.userChoice;
    status.textContent=choice?.outcome==='accepted'?'Installation accepted by the browser.':'You can install later from your browser menu.';
   }catch{status.textContent='Installation prompt unavailable; use the browser menu.'}
   finally{button.hidden=true;button.disabled=false}
  });
  window.addEventListener('appinstalled',()=>{deferred=null;button.hidden=true;status.textContent='App installed.';controls.hidden=false});
 }
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
})();
