const prefix='xiezhi:'+self.registration.scope+':';
const cacheName=prefix+'03d411e13078ca1a';
const assets=["analysis.js","app.js","art.js","assets/FONT-LICENSE.txt","assets/mark.svg","assets/ui.woff2","core.js","index.html","presentation.js","review.js","samples.js","samples/aidraft.xiezhi.json","samples/declared.xiezhi.json","samples/grammar.xiezhi.json","samples/night.xiezhi.json","samples/notes.xiezhi.json","samples/onepass.xiezhi.json","samples/outline.xiezhi.json","samples/paste.xiezhi.json","samples/research.xiezhi.json","samples/restore.xiezhi.json","samples/revision.xiezhi.json","samples/tampered.xiezhi.json","store.js","style.css","task.js","ui.js"];
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(assets.map(f=>new Request(new URL(f,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const target=new URL(e.request.url);
    if(e.request.mode==='navigate'&&target.pathname===new URL(self.registration.scope).pathname) target.pathname+='index.html';
    target.search='';
    return await cache.match(target)||Response.error();
  })());
});
