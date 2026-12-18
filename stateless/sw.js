const CACHE='canoe-shell-v1.2.3';
const ASSETS=['./','./index.html','./runtime.js','./lweb-canoe.js','./lweb-spec-v1.js','./lweb-spec-v1.json','./sha256.js','./node-runtime.js','./browser-host.js','./field-console.js','./scene96.js','./scene96-demo.html','./manifest.webmanifest','./canoe-icon.svg','./patch-manifest.json'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('canoe-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{const u=new URL(event.request.url);if(u.origin!==location.origin||event.request.method!=='GET')return;event.respondWith((async()=>{try{const response=await fetch(event.request);if(response.ok){const c=await caches.open(CACHE);c.put(event.request,response.clone())}return response}catch{const cached=await caches.match(event.request);return cached||caches.match('./index.html')}})())});
