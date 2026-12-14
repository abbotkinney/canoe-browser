/* Canoe local LWeb node adapter. Resolver and fixture are vendored byte-for-byte from abbotkinney/lweb PR #7. */
import {canonicalAnchorsBytes,canonicalStatesBytes,crc32Ieee,resolveReference,resolveCanoeRoute,decodeWireFragment} from './lweb-spec-v1.js';
const byId=id=>document.getElementById(id), encoder=new TextEncoder();
let fixture=null,verified=false;
function equalBytes(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i])}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function sha256Bytes(input){
 const n=input.length,total=Math.ceil((n+9)/64)*64,b=new Uint8Array(total);b.set(input);b[n]=128;
 const dv=new DataView(b.buffer),bits=n*8;dv.setUint32(total-8,Math.floor(bits/4294967296));dv.setUint32(total-4,bits>>>0);
 let h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];const r=(x,k)=>(x>>>k)|(x<<(32-k));
 for(let o=0;o<total;o+=64){const w=new Uint32Array(64);for(let x=0;x<16;x++)w[x]=dv.getUint32(o+x*4);for(let x=16;x<64;x++){const p=w[x-15],q=w[x-2],s0=r(p,7)^r(p,18)^(p>>>3),s1=r(q,17)^r(q,19)^(q>>>10);w[x]=(w[x-16]+s0+w[x-7]+s1)>>>0}
 let [a,c,d,e,f,g,j,k]=h;for(let x=0;x<64;x++){const S1=r(f,6)^r(f,11)^r(f,25),ch=(f&g)^(~f&j),t1=(k+S1+ch+SHA256_K[x]+w[x])>>>0,S0=r(a,2)^r(a,13)^r(a,22),maj=(a&c)^(a&d)^(c&d),t2=(S0+maj)>>>0;k=j;j=g;g=f;f=(e+t1)>>>0;e=d;d=c;c=a;a=(t1+t2)>>>0}
 h=[(h[0]+a)>>>0,(h[1]+c)>>>0,(h[2]+d)>>>0,(h[3]+e)>>>0,(h[4]+f)>>>0,(h[5]+g)>>>0,(h[6]+j)>>>0,(h[7]+k)>>>0]}
 const out=new Uint8Array(32),v=new DataView(out.buffer);h.forEach((x,i)=>v.setUint32(i*4,x));return out;
}
async function verifyCartridge(data){
 const c=data.cartridge, anchors=canonicalAnchorsBytes(c.anchors), states=canonicalStatesBytes(c.states);
 if(!equalBytes(anchors,encoder.encode(c.anchors_utf8)))throw Error('Anchor bytes differ from canonical fixture');
 if(!equalBytes(states,encoder.encode(c.states_utf8)))throw Error('State bytes differ from canonical fixture');
 if(anchors.length!==c.anchors_byte_length||states.length!==c.states_byte_length)throw Error('Cartridge byte length mismatch');
 if(crc32Ieee(states).toString(16).padStart(8,'0')!==c.states_crc32_ieee)throw Error('State CRC mismatch');
 const digest=sha256Bytes(anchors);
 if(hex(digest)!==c.anchors_sha256||hex(digest.slice(0,4))!==c.table_hash)throw Error('Anchor SHA-256/table hash mismatch');
}
function routeFor(r){let p='/';if(r.kind==='anchor')p='/a/'+r.anchor_id;if(r.kind==='state')p='/a/'+r.anchor_id+'/s/'+r.state_id;if(r.kind==='gateway')p='/g/'+r.gateway_id;return '#lweb='+r.table_hash+p}
function show(title,detail,kind){const p=byId('lweb-resource');if(!p)return;p.hidden=false;byId('lweb-kind').textContent=kind||'LWeb resource';byId('lweb-title').textContent=title;byId('lweb-detail').textContent=detail}
function render(r){
 const c=fixture.cartridge,list=byId('lweb-items');list.replaceChildren();
 if(r.kind==='cartridge'){show('Venice cartridge',c.anchors.length+' anchors · '+Object.keys(c.states).length+' states · table '+r.table_hash,'Cartridge');c.anchors.forEach(a=>{const li=document.createElement('li'),link=document.createElement('a');link.href=routeFor({kind:'anchor',table_hash:r.table_hash,anchor_id:a.id});link.textContent=a.name+' — anchor '+a.id;li.append(link);list.append(li)});return}
 if(r.kind==='anchor'){const a=c.anchors.find(x=>x.id===r.anchor_id);if(!a)throw Error('Anchor missing from cartridge');show(a.name,'Anchor '+a.id+' · lat_e7 '+a.lat_e7+' · lon_e7 '+a.lon_e7,'Anchor');return}
 if(r.kind==='state'){const a=c.anchors.find(x=>x.id===r.anchor_id),label=c.states[String(r.state_id)];if(!a||typeof label!=='string')throw Error('State missing from cartridge');show(label,'State '+r.state_id+' scoped to anchor '+a.id+' ('+a.name+')','Anchor state');return}
 show('Gateway '+r.gateway_id,'Typed gateway reference. Resolution does not imply a transport or remote fetch.','Gateway');
}
function reportError(e){const code=e&&e.code?e.code:'ERR_SYNTAX';show('Address not resolved',code+' — not present in the local cartridge. No network or external-browser fallback was attempted.','Local resolution error')}
async function navigate(input){
 const v=String(input||'').trim();if(!v)return false;
 if(!verified){show('LWeb unavailable','Cartridge integrity verification has not passed. Local resolution is disabled.','Integrity failure');return false}
 try{
  if(v.startsWith('#x256=')){const frame=decodeWireFragment(v);location.hash=v;show('RP13E envelope representation','19 bytes · '+hex(frame)+' · Base64URL representation valid. Authentication, replay, and admission are not performed here.','Wire frame');byId('lweb-items').replaceChildren();return true}
  if(v.startsWith('#lweb=')){const r=resolveCanoeRoute(v,fixture.registry);location.hash=routeFor(r);render(r);return true}
  if(v.startsWith('lweb://')||v.startsWith('@')){const r=resolveReference(v,fixture.registry);location.hash=routeFor(r);render(r);return true}
  const candidate=/^[a-z][a-z0-9+.-]*:/i.test(v)?v:'https://'+v;let url;
  try{url=new URL(candidate)}catch{throw Object.assign(Error('ERR_SYNTAX'),{code:'ERR_SYNTAX'})}
  if(!['http:','https:'].includes(url.protocol))throw Object.assign(Error('ERR_SYNTAX'),{code:'ERR_SYNTAX'});
  if(!confirm('This destination is outside LWeb. Leave Canoe and open '+url.href+'?'))return false;
  location.assign(url.href);return true;
 }catch(e){reportError(e);return false}
}
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a');if(!a)return;const t=a.dataset.canoeTarget||a.getAttribute('href')||'';if(t.startsWith('lweb://')||t.startsWith('@')||t.startsWith('#lweb=')||t.startsWith('#x256=')||/^https?:\/\//i.test(t)){e.preventDefault();navigate(t);return}if(t==='#'||t==='')e.preventDefault()},true);
async function boot(){
 try{
  const response=await fetch('./lweb-spec-v1.json',{cache:'no-cache'});if(!response.ok)throw Error('LWeb fixture unavailable');fixture=await response.json();await verifyCartridge(fixture);verified=true;
  byId('lweb-status').textContent='Venice cartridge verified · '+fixture.cartridge.table_hash.toUpperCase();
  const info=await CanoeRuntime.getInfo(),caps=await CanoeRuntime.listCapabilities();
  byId('node-status').textContent=info.name+' · '+info.trust+' · '+(caps.includes('device.identity')?'host identity capability available':'no host identity adapter')+' · local browser node';
  if(location.hash.startsWith('#lweb=')||location.hash.startsWith('#x256=')){await navigate(location.hash);return}
  render({kind:'cartridge',table_hash:fixture.cartridge.table_hash});
 }catch(e){verified=false;byId('lweb-status').textContent='Cartridge integrity failed · resolution disabled';byId('node-status').textContent='Canoe browser node · local-only mode';show('Cartridge unavailable',String(e.message||e),'Fail-closed status')}
}
window.CanoeLWeb=Object.freeze({navigate,resolve:r=>{if(!verified)throw Error('Cartridge not verified');return resolveReference(r,fixture.registry)},getStatus:()=>({verified,table_hash:verified?fixture.cartridge.table_hash:null})});
window.addEventListener('hashchange',()=>{if(!verified)return;const h=location.hash;try{if(h.startsWith('#lweb='))render(resolveCanoeRoute(h,fixture.registry));else if(h.startsWith('#x256='))navigate(h)}catch(e){reportError(e)}});
byId('nav').addEventListener('submit',e=>{e.preventDefault();navigate(byId('address').value)});
boot();
