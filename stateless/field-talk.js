import { RPJWebSocketAdapter, CanoeMeshLifecycle } from "./rpj-websocket-adapter.js";
import { LWebRTCDataChannelMesh } from "./webrtc-mesh-adapter.js";
import { createRPJSessionBridge } from "./browser-host.js";
const $=id=>document.getElementById(id);
const ANDROID_HEALTH="http://127.0.0.1:8765/v1/health";
const ANDROID_STATUS="http://127.0.0.1:8766/v1/status";
const ANDROID_MESSAGES="http://127.0.0.1:8766/v1/messages";
const ANDROID_SEND="http://127.0.0.1:8766/v1/message/send";
const ANDROID_LINK="http://127.0.0.1:8765/v1/hyperlink";
const RP13_SEND="http://127.0.0.1:8766/v1/rp13/send";
let peerCount=0,peers=[],localNodeId=0,active=false,stream=null,context=null,analyser=null,source=null,raf=0,recorder=null,speechStarted=0,lastVoice=0,pollHandle=0,peerRefreshHandle=0,pollBusy=false,mediaMime="",meshLifecycle=null,rtcMesh=null,rpjSession=null;
const VOICE_THRESHOLD=0.035,SILENCE_MS=850,MIN_SEGMENT_MS=300,MAX_SEGMENT_MS=2000,MAX_AUDIO_BYTES=5600;
const phySessions=new Map(),verifiedPeers=new Set(),sentOffers=new Set();
const incomingAudioQueue=[];let incomingPlaying=false;
function set(id,value){const e=$(id);if(e)e.textContent=value}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
export function parseOscarRequest(line){
 if(typeof line!=="string"||line.length>512||/[^\x20-\x7e]/.test(line))return {ok:false,reason:"Use printable ASCII: RESOLVE <reference> [budget=…]."};
 const parts=line.trim().split(/\s+/);if(parts.length<2||parts.length>3||parts[0]!=="RESOLVE")return {ok:false,reason:"Expected RESOLVE <reference> and optional budget."};
 const ref=parts[1],valid=ref==="self"||/^obj:[0-9a-f]{64}$/.test(ref)||/^route:[A-Za-z0-9_.-]{1,64}$/.test(ref)||/^table:[A-Za-z0-9_.-]{1,64}@[1-9][0-9]*#[0-9a-f]{64}$/.test(ref)||/^row:[A-Za-z0-9_.-]{1,64}@[1-9][0-9]*#[0-9a-f]{64}\/[0-9]+$/.test(ref);
 if(!valid)return {ok:false,reason:"Reference is not valid OSCAR syntax."};
 if(parts[2]){if(!/^budget=(?:(?:bytes|cpu_ms|wall_ms|retries):[0-9]+)(?:,(?:bytes|cpu_ms|wall_ms|retries):[0-9]+)*$/.test(parts[2]))return {ok:false,reason:"Budget syntax is invalid."};const keys=parts[2].slice(7).split(",").map(x=>x.split(":")[0]);if(new Set(keys).size!==keys.length)return {ok:false,reason:"Budget keys cannot repeat."};}
 if(ref==="self"&&parts[2])return {ok:false,reason:"RESOLVE self is constant-size; omit the budget."};
 return {ok:true,request:line.trim(),reference:ref};
}
function randomHex(bytes=16){const a=new Uint8Array(bytes);crypto.getRandomValues(a);return Array.from(a,x=>x.toString(16).padStart(2,"0")).join("")}
export function fiveBitSigil(nodeId){if(!Number.isInteger(nodeId)||nodeId<1||nodeId>65534)throw new RangeError("node ID must be 1..65534");return (nodeId^(nodeId>>>5)^(nodeId>>>10))&31}
export function fiveBitEdge(parentSigil,childSigil){if(!Number.isInteger(parentSigil)||parentSigil<0||parentSigil>31||!Number.isInteger(childSigil)||childSigil<0||childSigil>31||parentSigil===childSigil)throw new RangeError("distinct five-bit sigils required");return parentSigil^childSigil}
export function reverseFiveBitHop(currentSigil,edgeToken){if(!Number.isInteger(currentSigil)||currentSigil<0||currentSigil>31||!Number.isInteger(edgeToken)||edgeToken<0||edgeToken>31)throw new RangeError("five-bit values required");return currentSigil^edgeToken}
function sendApp(type,fields={}){
 if(!(localNodeId>0))throw new Error("Connect this phone's LWeb node first");
 const message={schema:"lweb.app-message/1",type,from_node_id:localNodeId,...fields};
 return fetch(ANDROID_SEND,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(message)}).then(async r=>{const d=await r.json();if(!r.ok||d.accepted!==true)throw new Error(d.error||"Node bridge rejected message");return d});
}
async function refreshPeers(){
 const r=await fetch(ANDROID_STATUS,{cache:"no-store"});if(!r.ok)throw Error("BLE status HTTP "+r.status);
 const d=await r.json();peerCount=Number(d.connected_peers||0);peers=Array.isArray(d.peers)?d.peers:[];
 const present=new Set(peers.map(p=>Number(p.id)));
 for(const id of Array.from(verifiedPeers))if(!present.has(id))verifiedPeers.delete(id);
 for(const id of Array.from(sentOffers))if(!present.has(id)){sentOffers.delete(id);phySessions.delete(id);}
 set("peerState",peerCount+" connected BLE peer(s)");set("peerList",peers.length?peers.map(p=>"Node "+p.id).join(" · "):"Connected radio links are present; peer HELLO identities are still being learned.");
 $("sendHello").disabled=!(localNodeId>0&&peerCount>0);
 set("phyPeers",verifiedPeers.size+" PHY links");
 if(peers.length)startParentChildDiscovery();
 return d;
}
async function connectNode(){
 set("hostState","Checking Android node…");
 try{
  const r=await fetch(ANDROID_HEALTH,{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);
  const d=await r.json();if(d.service!=="lweb-resource-node"||d.status!=="ready")throw Error("Android LWeb node is not ready");
  set("hostState","Phone node online");localNodeId=Number(d.local_node_id||0);
  set("hostDetail","Node ID "+(localNodeId||"unknown")+" · Android LWeb host ready.");
  await refreshPeers();startMessagePolling();
 }catch(e){set("hostState","Phone host unavailable");set("hostDetail",String(e.message||e)+". Start LWeb Node + BLE in the Android host app.");}
}

async function connectBrowserMesh(){
 const config=window.__LWEB_MESH_BOOTSTRAP__;
 if(!config){set("meshState","Browser stream not provisioned");set("meshDetail","This stateless page needs a host-issued one-use join code and a provisioned LWebNodeRuntime. No shared secret is embedded in the page.");return}
 try{
  if(rtcMesh)await rtcMesh.stop();
  if(meshLifecycle)await meshLifecycle.stop();
  if(rpjSession)rpjSession.close();
  let localIdentity;
  try{localIdentity=config.nodeRuntime.getIdentity();}catch{localIdentity=await config.nodeRuntime.initialize();}
  rpjSession=config.sessionBridge||await createRPJSessionBridge({
   apiBase:config.apiBase,joinCode:config.joinCode,gatewayId:localIdentity.gateway_id
  });
  const adapter=new RPJWebSocketAdapter({
   url:config.streamUrl,tokenProvider:rpjSession.tokenProvider,signEnvelope:rpjSession.signEnvelope,
   onStatus:s=>{set("meshState",s.state);if(s.message)set("meshDetail",s.message);else if(s.anchor_crc32)set("meshDetail","Subscribed · anchors "+s.anchor_crc32);},
   WebSocketImpl:config.WebSocketImpl
  });
  if(config.rtcConfiguration){
   if(typeof config.verifyPinnedKey!=="function"||typeof config.sentinelAuthorize!=="function"||typeof config.crawlwayObserve!=="function")
    throw new Error("WebRTC requires pinned identity verification, Sentinel authorization and Crawlway observation callbacks");
   rtcMesh=new LWebRTCDataChannelMesh({
    nodeRuntime:config.nodeRuntime,sendSignal:message=>adapter.sendSignal(message),
    subscribeSignals:handler=>adapter.subscribeSignals(handler),
    verifyPinnedKey:config.verifyPinnedKey,sentinelAuthorize:config.sentinelAuthorize,
    crawlwayObserve:config.crawlwayObserve,rtcConfiguration:config.rtcConfiguration,
    onPeer:async event=>{
     set("meshDetail","WebRTC "+event.state+" · peer "+(event.gateway_id??""));
     if(event.state==="discovered"&&config.autoConnectPeers===true&&localIdentity.gateway_id<event.gateway_id){
      try{await rtcMesh.connect(event.announcement)}catch(error){set("meshDetail","Peer connect rejected: "+String(error.message||error));}
     }
    }
   });
   if(!config.adapterHub.adapters?.has(rtcMesh.adapter_id))config.adapterHub.addAdapter(rtcMesh);
  }
  meshLifecycle=new CanoeMeshLifecycle({
   nodeRuntime:config.nodeRuntime,adapterHub:config.adapterHub,adapter,
   anchorIds:config.anchorIds||[],
   onFrame:item=>{set("meshDetail","RP-13 frame received via "+item.adapter_id+" · "+item.frame.length+" bytes · "+(item.status||"admitted"));if(typeof config.onFrame==="function")config.onFrame(item);}
  });
  const identity=await meshLifecycle.start();
  if(rtcMesh)await rtcMesh.start();
  set("meshState","Browser node online · "+identity.gateway_id);
  set("meshDetail","Host-issued session active. Signed peer discovery and WebRTC are enabled when a pinned peer verifier and ICE configuration are provisioned.");
 }catch(e){set("meshState","Browser mesh unavailable");set("meshDetail",String(e.message||e));}
}

async function sendHello(){
 if(!(localNodeId>0&&peerCount>0)){set("hostDetail","HELLO not sent: connect the phone node and at least one BLE peer first.");return}
 const frame=new Uint8Array(13),view=new DataView(frame.buffer);frame[0]=0x01;view.setUint16(1,localNodeId);view.setUint16(3,0x0004);view.setUint32(5,0xed5de7e1);view.setUint32(9,Math.floor(Date.now()/1000)>>>0);
 try{const r=await fetch(RP13_SEND,{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:frame});const d=await r.json();if(!r.ok||d.accepted!==true)throw Error(d.error||"HELLO rejected");set("hostDetail","13-byte RP13 HELLO queued to "+d.queued_peers+" peer(s). Application messages use the separate LWeb PHY channel.");}catch(e){set("hostDetail","HELLO failed: "+String(e.message||e))}
}
async function startParentChildDiscovery(){
 set("phyState","Legacy sigil challenge disabled");
 set("phyDetail","The five-bit XOR challenge is retained only for compatibility tests. No live membership or reachability edge is created until the upgraded 36/72-symbol specification is ratified.");
 return;
 /* Historical implementation retained below for source archaeology only.
 if(!localNodeId)return;
 for(const peer of peers){
  const peerId=Number(peer.id);if(!Number.isInteger(peerId)||peerId<1||peerId>65534||peerId===localNodeId)continue;
  const prior=phySessions.get(peerId);
  if(prior&&prior.state!=="round-trip-observed"&&Date.now()-prior.startedAt>15000){phySessions.delete(peerId);sentOffers.delete(peerId);}
  if(localNodeId>peerId||verifiedPeers.has(peerId)||sentOffers.has(peerId))continue;
  const parentSigil=fiveBitSigil(localNodeId),childSigil=fiveBitSigil(peerId),edgeToken=fiveBitEdge(parentSigil,childSigil);
  if(edgeToken>31||parentSigil===childSigil){set("phyState","Sigil collision");set("phyDetail","Five-bit collision between nodes "+localNodeId+" and "+peerId+"; no PHY edge claimed.");continue;}
  const session={sessionId:randomHex(8),parentId:localNodeId,childId:peerId,parentSigil,childSigil,edgeToken,tableHash:"ed5de7e1",parentNonce:randomHex(16),role:"parent",state:"offer-sent",startedAt:Date.now()};
  phySessions.set(peerId,session);sentOffers.add(peerId);
  try{await sendApp("sigil.parent.offer",{to_node_id:peerId,session_id:session.sessionId,parent_node_id:localNodeId,child_node_id:peerId,parent_sigil:parentSigil,child_sigil:childSigil,edge_token:edgeToken,table_hash:session.tableHash,parent_nonce:session.parentNonce});set("phyState","Negotiating");set("phyDetail","Parent offer sent to node "+peerId+" · 5-bit edge "+edgeToken+". Waiting for reciprocal challenge.");}
  catch(e){sentOffers.delete(peerId);set("phyState","PHY transport unavailable");set("phyDetail",String(e.message||e));}
 }
}
*/
function validFiveBit(n){return Number.isInteger(n)&&n>=0&&n<=31}
async function recordPhyLink(peerId,session){
 const body={local_node_id:localNodeId,peer_node_id:peerId,parent_sigil:session.parentSigil,child_sigil:session.childSigil,edge_token:session.edgeToken,table_hash:session.tableHash,session_id:session.sessionId,role:session.role,round_trip_ms:Math.min(600000,Math.max(0,Date.now()-session.startedAt)),observed_at_ms:Date.now()};
 try{
  let d=null;
  for(let attempt=0;attempt<5;attempt++){
   const r=await fetch(ANDROID_LINK,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
   d=await r.json();
   if(r.ok&&d.accepted===true)break;
   if(attempt<4&&String(d.error||"").includes("both local and peer nodes")){await new Promise(resolve=>setTimeout(resolve,300));continue;}
   throw Error(d.error||"topology rejected hyperlink");
  }
  if(!d?.accepted)throw Error("topology persistence timed out");
  set("phyDetail","Five-bit PHY round trip with node "+peerId+" recorded in LWeb topology · map revision "+d.revision+". Link is reachable, not authenticated or authorized.");
 }catch(e){set("phyDetail","BLE challenge round trip with node "+peerId+" completed, but topology persistence failed: "+String(e.message||e));}
}
async function handlePhy(m){
 const from=Number(m.from_node_id??m.peer_node_id),to=Number(m.to_node_id??0);if(to&&to!==localNodeId)return;
 const sessionId=String(m.session_id||"");if(!/^[0-9a-f]{16}$/.test(sessionId)||!Number.isInteger(from)||from<1)return;
 if(m.type==="sigil.parent.offer"){
  const parentSigil=Number(m.parent_sigil),childSigil=Number(m.child_sigil),edge=Number(m.edge_token);
  if(Number(m.parent_node_id)!==from||Number(m.child_node_id)!==localNodeId||localNodeId<from||!validFiveBit(parentSigil)||!validFiveBit(childSigil)||edge!==(parentSigil^childSigil)||parentSigil!==fiveBitSigil(from)||childSigil!==fiveBitSigil(localNodeId)||m.table_hash!=="ed5de7e1"||typeof m.parent_nonce!=="string"||!/^[0-9a-f]{32}$/.test(m.parent_nonce))return;
  const session={sessionId,parentId:from,childId:localNodeId,parentSigil,childSigil,edgeToken:edge,tableHash:m.table_hash,parentNonce:m.parent_nonce,childNonce:randomHex(16),role:"child",state:"accept-sent",startedAt:Date.now()};
  phySessions.set(from,session);
  await sendApp("sigil.child.accept",{to_node_id:from,session_id:sessionId,parent_node_id:from,child_node_id:localNodeId,parent_nonce_echo:session.parentNonce,child_nonce:session.childNonce,table_hash:session.tableHash});
  set("phyState","Child challenge sent");set("phyDetail","Accepted parent node "+from+" · five-bit edge "+edge+". Waiting for parent confirmation.");
 }else if(m.type==="sigil.child.accept"){
  const session=phySessions.get(from);if(!session||session.role!=="parent"||session.sessionId!==sessionId||m.parent_nonce_echo!==session.parentNonce||m.table_hash!==session.tableHash||typeof m.child_nonce!=="string"||!/^[0-9a-f]{32}$/.test(m.child_nonce))return;
  session.childNonce=m.child_nonce;session.state="confirm-sent";
  await sendApp("sigil.parent.confirm",{to_node_id:from,session_id:sessionId,parent_node_id:localNodeId,child_node_id:from,parent_nonce_echo:session.parentNonce,child_nonce_echo:session.childNonce,table_hash:session.tableHash});
 }else if(m.type==="sigil.parent.confirm"){
  const session=phySessions.get(from);if(!session||session.role!=="child"||session.sessionId!==sessionId||m.parent_nonce_echo!==session.parentNonce||m.child_nonce_echo!==session.childNonce||m.table_hash!==session.tableHash)return;
  session.state="round-trip-observed";verifiedPeers.add(from);
  await sendApp("sigil.child.confirmed",{to_node_id:from,session_id:sessionId,parent_node_id:from,child_node_id:localNodeId,parent_nonce_echo:session.parentNonce,child_nonce_echo:session.childNonce,table_hash:session.tableHash});
  await recordPhyLink(from,session);
  set("phyState","PHY linked · child");set("phyPeers",verifiedPeers.size+" PHY links");set("phyDetail","Reciprocal five-bit parent/child challenge completed with node "+from+". Observed link only; not cryptographic identity or authorization.");
 }else if(m.type==="sigil.child.confirmed"){
  const session=phySessions.get(from);if(!session||session.role!=="parent"||session.sessionId!==sessionId||m.parent_nonce_echo!==session.parentNonce||m.child_nonce_echo!==session.childNonce||m.table_hash!==session.tableHash)return;
  session.state="round-trip-observed";verifiedPeers.add(from);
  await recordPhyLink(from,session);
  set("phyState","PHY linked · parent");set("phyPeers",verifiedPeers.size+" PHY links");set("phyDetail","Reciprocal five-bit parent/child challenge completed with node "+from+". Observed link only; not cryptographic identity or authorization.");
 }
}
function answerOscar(request){
 const parsed=parseOscarRequest(request);if(!parsed.ok)return {status:"REFUSE",detail:parsed.reason};
 if(parsed.reference==="self")return {status:"OK",ref:"self",info:{identity:"lweb-node-"+localNodeId,node_id:localNodeId,caps:["rp13-v1","lweb.app-message/1","voice.audio"],routes:["map","resource","rp13","voice"],authority:"none-implied"}};
 if(parsed.reference.startsWith("route:")){
  const route=parsed.reference.slice(6),routes={map:"/v1/map",resource:"/v1/catalog",rp13:"RP13 v1 BLE frame transport",voice:"LWeb application audio messages"};
  return routes[route]?{status:"OK",ref:parsed.reference,info:{route,target:routes[route],authority:"none"}}:{status:"DEFER",ref:parsed.reference,info:{missing:"route_not_available"}};
 }
 return {status:"DEFER",ref:parsed.reference,info:{missing:"resource_not_in_local_OSCAR_registry"}};
}
async function handleAppMessage(m){
 const type=m.type,from=Number(m.from_node_id??m.peer_node_id);
 if(type.startsWith("sigil.")){try{await handlePhy(m)}catch(e){set("phyDetail","PHY exchange error: "+String(e.message||e))}return}
 if(type==="oscar.request"){
  const response=answerOscar(String(m.request||""));
  await sendApp("oscar.response",{to_node_id:from,request:m.request,response,from_node_id:localNodeId});
  set("askResult","Incoming OSCAR request from node "+from+"\n"+m.request+"\n"+response.status+" "+JSON.stringify(response.info));
 }else if(type==="oscar.response"){
  const result=m.response||{};set("askResult","Response from node "+from+"\n"+String(m.request||"")+"\n"+String(result.status||"UNKNOWN")+" "+JSON.stringify(result.info||result));
  if(active&&result.status==="OK")speakIncoming("Node "+from+" says "+(result.info?.identity||result.info?.route||"request resolved"),"node "+from);
 }else if(type==="voice.audio"){
  try{
   if(recorder?.state==="recording")finishSegment();
   const encoded=String(m.audio_base64||"");
   if(encoded.length>Math.ceil(MAX_AUDIO_BYTES*4/3)+4||!/^audio\/(webm|mp4|ogg)(;|$)/.test(String(m.content_type||"")))throw Error("audio type or size is outside the allowed profile");
   const raw=atob(encoded),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
   if(bytes.length>MAX_AUDIO_BYTES||Number(m.byte_length)!==bytes.length||!/^[0-9a-f]{64}$/.test(String(m.sha256||"")))throw Error("audio length or digest metadata is invalid");
   const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),actual=Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
   if(actual!==m.sha256)throw Error("incoming audio SHA-256 mismatch");
   const audio=$("incomingAudio"),url=URL.createObjectURL(new Blob([bytes],{type:m.content_type||"audio/webm"}));audio.hidden=false;
   if(active){incomingAudioQueue.push(url);playNextIncoming();}
   else{audio.src=url;}
   set("talkDetail","Incoming voice from node "+from+" · "+bytes.length+" bytes");
  }catch(e){set("talkDetail","Could not decode node audio: "+String(e.message||e))}
 }else if(type==="voice.text"&&typeof m.text==="string")speakIncoming(m.text,"node "+from);
}
async function pollMessages(){
 if(pollBusy)return;pollBusy=true;
 try{const r=await fetch(ANDROID_MESSAGES,{cache:"no-store"});if(!r.ok)throw Error("message poll HTTP "+r.status);const d=await r.json();for(const m of (d.messages||[]))await handleAppMessage(m);}
 catch(e){if(localNodeId)set("hostDetail","Node connected; message channel unavailable: "+String(e.message||e))}
 finally{pollBusy=false}
}
function startMessagePolling(){if(!pollHandle){pollMessages();pollHandle=setInterval(pollMessages,450)}if(!peerRefreshHandle)peerRefreshHandle=setInterval(()=>refreshPeers().catch(()=>{}),1800);connectStatusSocket()}
function connectStatusSocket(){/* Android node messages use the loopback HTTP queue; no WebSocket service is assumed. */}
function playNextIncoming(){
 const audio=$("incomingAudio");if(!active||incomingPlaying||!incomingAudioQueue.length)return;
 const url=incomingAudioQueue.shift();incomingPlaying=true;audio.src=url;
 const done=()=>{if(audio.src===url)URL.revokeObjectURL(url);incomingPlaying=false;playNextIncoming()};
 audio.onended=done;audio.onerror=done;
 const p=audio.play();if(p?.catch)p.catch(()=>{incomingPlaying=false;set("talkDetail","Node audio received. Tap Play if autoplay is blocked.");});
}
function interruptIncoming(){
 const audio=$("incomingAudio");audio.pause();audio.onended=null;audio.onerror=null;
 if(audio.src.startsWith("blob:"))URL.revokeObjectURL(audio.src);
 audio.removeAttribute("src");incomingAudioQueue.forEach(URL.revokeObjectURL);incomingAudioQueue.length=0;incomingPlaying=false;
}
function speakIncoming(text,from){
 set("talkDetail","Incoming from "+from+": "+text);
 if(!active||!window.speechSynthesis)return;
 interruptIncoming();window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);
 utterance.onstart=()=>{if(recorder?.state==="recording")finishSegment()};
 window.speechSynthesis.speak(utterance);
}
function pickMime(){for(const t of ["audio/webm;codecs=opus","audio/webm","audio/mp4"])if(window.MediaRecorder?.isTypeSupported?.(t))return t;return ""}
async function sendVoiceSegment(blob){
 const stamp=new Date().toISOString().replace(/[:.]/g,"-"),ext=blob.type.includes("mp4")?".mp4":".webm";
 download(blob,"canoe-voice-"+stamp+ext);
 if(!active||peerCount<1){set("transcript","Voice saved locally · no active BLE peer to receive it.");return}
 if(blob.size>MAX_AUDIO_BYTES){set("transcript","Voice saved locally · "+blob.size+" bytes exceeds the 5600-byte BLE message cap.");return}
 try{
  const bytes=new Uint8Array(await blob.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),sha256=digest.map(x=>x.toString(16).padStart(2,"0")).join("");
  const d=await sendApp("voice.audio",{content_type:blob.type||"audio/webm",audio_base64:btoa(binary),byte_length:blob.size,sha256});
  set("transcript","Voice sent to "+d.queued_peers+" peer(s) · "+blob.size+" bytes · local backup saved.");
 }catch(e){set("transcript","Voice saved locally; BLE send failed: "+String(e.message||e))}
}
function beginSegment(){
 if(!active||recorder?.state==="recording")return;
 mediaMime=pickMime();const segmentChunks=[];
 try{
  const current=new MediaRecorder(stream,mediaMime?{mimeType:mediaMime,audioBitsPerSecond:16000}: {audioBitsPerSecond:16000});
  current.ondataavailable=e=>{if(e.data?.size)segmentChunks.push(e.data)};
  current.onstop=()=>{const blob=new Blob(segmentChunks,{type:mediaMime||"audio/webm"});if(blob.size>250)sendVoiceSegment(blob)};
  recorder=current;current.start(200);speechStarted=Date.now();set("talkState","Recording speech");
 }catch(e){set("talkDetail","Recorder unavailable: "+String(e.message||e))}
}
function finishSegment(){const current=recorder;if(current?.state==="recording"){recorder=null;current.stop();set("talkState","Listening")}}
function monitor(){
 if(!active||!analyser)return;
 const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);let sum=0;
 for(const v of data){const n=(v-128)/128;sum+=n*n}
 const rms=Math.sqrt(sum/data.length),now=Date.now();$("level").style.width=Math.min(100,rms*900)+"%";
 if(rms>VOICE_THRESHOLD){
  lastVoice=now;if(window.speechSynthesis?.speaking)window.speechSynthesis.cancel();interruptIncoming();
  if(recorder?.state==="recording"&&now-speechStarted>=MAX_SEGMENT_MS)finishSegment();
  beginSegment();
 }else if(recorder?.state==="recording"&&now-lastVoice>SILENCE_MS&&now-speechStarted>MIN_SEGMENT_MS)finishSegment();
 raf=requestAnimationFrame(monitor);
}
async function startTalk(){
 if(active)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){set("talkDetail","This browser does not support microphone recording.");return}
 try{
  if(!localNodeId)await connectNode();
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  context=new AudioContext();await context.resume();source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
  active=true;$("startTalk").disabled=true;$("stopTalk").disabled=false;set("talkState","Listening automatically");
  set("talkDetail","Hands-free is on. Speak normally; silence closes and sends a voice message to connected peers.");if(localNodeId)startMessagePolling();monitor();
 }catch(e){set("talkDetail","Microphone permission or audio setup failed: "+String(e.message||e))}
}
function stopTalk(){
 active=false;cancelAnimationFrame(raf);interruptIncoming();finishSegment();stream?.getTracks().forEach(t=>t.stop());stream=null;context?.close().catch(()=>{});context=null;source=null;analyser=null;
 window.speechSynthesis?.cancel();$("startTalk").disabled=false;$("stopTalk").disabled=true;set("talkState","Off");$("level").style.width="0%";set("talkDetail","Hands-free is off. Completed segments were saved locally.");
}
if(typeof document!=="undefined"){
document.querySelectorAll("[data-request]").forEach(el=>el.addEventListener("click",()=>{$("oscarRequest").value=el.dataset.request;$("validateAsk").click()}));
$("validateAsk").addEventListener("click",()=>{const p=parseOscarRequest($("oscarRequest").value.trim());set("askResult",p.ok?"VALID OSCAR RESOLVE REQUEST\n"+p.request:"REFUSED\n"+p.reason)});
$("askNodes").addEventListener("click",async()=>{const p=parseOscarRequest($("oscarRequest").value.trim());if(!p.ok){set("askResult","REFUSED\n"+p.reason);return}try{const d=await sendApp("oscar.request",{request:p.request,to_node_id:0});set("askResult","OSCAR request queued to "+d.queued_peers+" nearby peer(s). Waiting for node replies…");}catch(e){set("askResult","OSCAR send failed: "+String(e.message||e))}});
$("saveAsk").addEventListener("click",()=>{const p=parseOscarRequest($("oscarRequest").value.trim());if(!p.ok){set("askResult","REFUSED\n"+p.reason);return}download(new Blob([JSON.stringify({protocol:"oscar.resolve/1",request:p.request},null,2)],{type:"application/json"}),"oscar-request.json");set("askResult","Saved oscar-request.json.")});
$("connect").addEventListener("click",connectNode);
$("connectMesh").addEventListener("click",connectBrowserMesh);
$("refresh").addEventListener("click",()=>refreshPeers().catch(e=>set("peerList",String(e.message||e))));
$("sendHello").addEventListener("click",sendHello);
$("startTalk").addEventListener("click",startTalk);
$("stopTalk").addEventListener("click",stopTalk);
window.addEventListener("beforeunload",()=>{stopTalk();if(meshLifecycle)meshLifecycle.stop();if(pollHandle)clearInterval(pollHandle);if(peerRefreshHandle)clearInterval(peerRefreshHandle)});
window.addEventListener("load",()=>{connectNode().finally(()=>startTalk())},{once:true});
}
