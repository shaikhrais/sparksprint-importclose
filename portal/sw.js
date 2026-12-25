// Network-only install worker. No CacheStorage, persistence, API interception, prefetch or background sync.
const allowedNavigation=new Set(["/"]);
const offlineHtml="<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow,noarchive\"><title>ImportClose sample workspace — connection required</title></head><body><main><h1>Connection required</h1><p>ImportClose sample workspace is unavailable offline. Reconnect to the internet and reopen this page. No records, documents, sessions or prior pages are stored by this app.</p><p><a href=\"/\">Open home</a></p></main></body></html>";
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 // Do not intercept APIs, authentication, uploads, files, query variants, payments, or assets.
 if(request.method!=='GET'||request.mode!=='navigate'||request.destination!=='document'||url.origin!==self.location.origin||url.search||request.headers.has('authorization')||!allowedNavigation.has(url.pathname))return;
 event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(offlineHtml,{status:503,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','x-robots-tag':'noindex, nofollow, noarchive','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}})));
});
