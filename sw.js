// Coach 2.2: versioned cache, network-first for code, no cross-origin/private API caching.
const CACHE='ucg-v2-3-1-schedule';
const CORE=['./','./app/','./app/coach-core.mjs','./app/coach-ui.mjs','./app/coach-fit.mjs', './app/coach-theme.css', './app/coach-visual.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png','./icons/apple-touch-icon.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('ucg-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==location.origin)return;
 if(r.mode==='navigate'||/\.(?:m?js|html|css|webmanifest)$/.test(u.pathname)){
  e.respondWith((async()=>{const c=await caches.open(CACHE);try{const res=await fetch(r);if(res.ok)await c.put(r,res.clone());return res}catch{const m=await c.match(r,{ignoreSearch:true});return m||(r.mode==='navigate'?await c.match('./app/'):null)||new Response('Offline',{status:503})}})());return;
 }
 e.respondWith((async()=>{const c=await caches.open(CACHE);const m=await c.match(r);if(m)return m;try{const res=await fetch(r);if(res.ok)await c.put(r,res.clone());return res}catch{return new Response('Offline',{status:503})}})());
});
