const CACHE='canoe-shell-v1.11.0';
const ASSETS=['./','./index.html','./runtime.js','./lweb-canoe.js','./lweb-spec-v1.js','./lweb-spec-v1.json','./sha256.js','./node-runtime.js','./browser-host.js','./manifest.webmanifest','./patch-manifest.json','./socal/','./socal/index.html','./socal/rp13-gate.js','./socal/socal-topology.json','./socal/topology-v2.js','./socal/topology-ux.js','./socal/interop.js','./socal/live-paths.js','./socal/paths-live.json','./radio/path-record.js','./radio/path-ingest.js','./radio/path-listen.js','./radio/mt-band.js','./radio/meshcore.js','./radio/meshtastic.js','./radio/codex.js','./radio/codex.json','./socal/vendor/socal-basemap.json','./socal/vendor/socal-places.json','./socal/vendor/lweb-spaces.json','./socal/vendor/rp13_state_engine.js','./socal/vendor/topology-core.js','./socal/vendor/rp13_atoms.js','./socal/vendor/vectors.json','./socal/vendor/ca-outline.json','./bell/index.html','./bell/bell.js','./tv/index.html','./tv/tv.js','./chirp/index.html','./chirp/modem.js','./chirp/chat.js','./skin.js','./spaces/index.html','./spaces/space.js','./spaces/air.js','./vm/index.html','./vm/canoe-vm.js','./vm/radio.js','./vm/q6sled.js','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('canoe-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(u.origin!==location.origin||event.request.method!=='GET')return;
 const refresh=u.searchParams.has('refresh');
 event.respondWith((async()=>{
  if(!refresh){const cached=await caches.match(event.request);if(cached)return cached;}
  try{const response=await fetch(event.request);if(response.ok){const c=await caches.open(CACHE);c.put(refresh?new Request(u.origin+u.pathname):event.request,response.clone())}return response}
  catch{const cached=await caches.match(event.request);if(cached)return cached;return new Response('Canoe resource is not available offline.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})}
 })());
});
