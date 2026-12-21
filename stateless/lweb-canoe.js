/* Canoe local LWeb node adapter. Resolver and fixture are vendored byte-for-byte from abbotkinney/lweb PR #7. */
import {sha256Bytes} from './sha256.js';
import {parseMapAddress,mapFragment,mapAddress} from './socal/interop.js';
import {canonicalAnchorsBytes,canonicalStatesBytes,crc32Ieee,resolveReference,resolveCanoeRoute,decodeWireFragment} from './lweb-spec-v1.js';
const byId=id=>document.getElementById(id), encoder=new TextEncoder();
let fixture=null,verified=false;
function equalBytes(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i])}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}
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
 let mp=null;try{mp=parseMapAddress(v)}catch(e){reportError(e);return false}
 if(mp){location.href='./socal/index.html'+mapFragment(mp);return true}   // map table: nodes, Spaces, path records (no cartridge needed)
 const sg=v.match(/^(?:web\+)?lweb:(\/\/)?([0-9a-hjkmnp-tv-z]{6})$/i);
 if(sg&&!sg[1]){location.href='./spaces/index.html#lweb:'+sg[2].toUpperCase();return true}
 if(!verified){show('LWeb unavailable','Cartridge integrity verification has not passed. Local resolution is disabled.','Integrity failure');return false}
 try{
  if(v.startsWith('#x256=')){const frame=decodeWireFragment(v);location.hash=v;show('RP13E envelope representation','19 bytes · '+hex(frame)+' · Base64URL representation valid. Authentication, replay, and admission are not performed here.','Wire frame');byId('lweb-items').replaceChildren();return true}
  if(v.startsWith('#lweb=')){const r=resolveCanoeRoute(v,fixture.registry);location.hash=routeFor(r);render(r);return true}
  if(sg){try{const r=resolveReference(v,fixture.registry);location.hash=routeFor(r);render(r);return true}catch{location.href='./spaces/index.html#lweb:'+sg[2].toUpperCase();return true}}
  if(v.startsWith('lweb://')||v.startsWith('@')){const r=resolveReference(v,fixture.registry);location.hash=routeFor(r);render(r);return true}
  const candidate=/^[a-z][a-z0-9+.-]*:/i.test(v)?v:'https://'+v;let url;
  try{url=new URL(candidate)}catch{throw Object.assign(Error('ERR_SYNTAX'),{code:'ERR_SYNTAX'})}
  if(!['http:','https:'].includes(url.protocol))throw Object.assign(Error('ERR_SYNTAX'),{code:'ERR_SYNTAX'});
  if(!window.confirm('This destination is outside LWeb. Leave Canoe and open '+url.href+'?'))return false;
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
  const ma=byId('map-address');if(ma)ma.textContent=mapAddress();
  render({kind:'cartridge',table_hash:fixture.cartridge.table_hash});
 }catch(e){verified=false;byId('lweb-status').textContent='Cartridge integrity failed · resolution disabled';byId('node-status').textContent='Canoe browser node · local-only mode';show('Cartridge unavailable',String(e.message||e),'Fail-closed status')}
}
window.CanoeLWeb=Object.freeze({navigate,mapAddress,resolve:r=>{if(!verified)throw Error('Cartridge not verified');return resolveReference(r,fixture.registry)},getStatus:()=>({verified,table_hash:verified?fixture.cartridge.table_hash:null})});
window.addEventListener('hashchange',()=>{const h=location.hash;if(h.startsWith('#lweb=')){let mp=null;try{mp=parseMapAddress(h)}catch{}if(mp){navigate(h);return}}if(!verified)return;try{if(h.startsWith('#lweb='))render(resolveCanoeRoute(h,fixture.registry));else if(h.startsWith('#x256='))navigate(h)}catch(e){reportError(e)}});
byId('nav').addEventListener('submit',e=>{e.preventDefault();navigate(byId('address').value)});
boot();
