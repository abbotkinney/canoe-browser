const $=id=>document.getElementById(id);
const ANDROID_HEALTH="http://127.0.0.1:8765/v1/health";
const ANDROID_STATUS="http://127.0.0.1:8766/v1/status";
const STATUS_WS="ws://127.0.0.1:8767";
let peerCount=0,active=false,stream=null,context=null,analyser=null,source=null,raf=0,recorder=null,chunks=[],speechStarted=0,lastVoice=0,ws=null,mediaMime="";
const VOICE_THRESHOLD=0.035, SILENCE_MS=850, MIN_SEGMENT_MS=300;
function set(id,text){const e=$(id);if(e)e.textContent=text}
export function parseOscarRequest(line){
 if(typeof line!=="string"||line.length>512||!/^RESOLVE /.test(line)||/[^\x20-\x7e]/.test(line))return {ok:false,reason:"Use printable ASCII: RESOLVE <reference> [budget=…]."};
 const parts=line.trim().split(/\s+/);if(parts.length<2||parts.length>3)return {ok:false,reason:"Expected one reference and optional budget."};
 const ref=parts[1];let valid=ref==="self"||/^obj:[0-9a-f]{64}$/.test(ref)||/^route:[A-Za-z0-9_.-]{1,64}$/.test(ref)||/^table:[A-Za-z0-9_.-]{1,64}@[1-9][0-9]*#[0-9a-f]{64}$/.test(ref)||/^row:[A-Za-z0-9_.-]{1,64}@[1-9][0-9]*#[0-9a-f]{64}\\/[0-9]+$/.test(ref);
 if(!valid)return {ok:false,reason:"Reference is not valid OSCAR syntax."};
 if(parts[2]){if(!/^budget=(?:(?:bytes|cpu_ms|wall_ms|retries):[0-9]+)(?:,(?:bytes|cpu_ms|wall_ms|retries):[0-9]+)*$/.test(parts[2]))return {ok:false,reason:"Budget syntax is invalid."};const keys=parts[2].slice(7).split(",").map(x=>x.split(":")[0]);if(new Set(keys).size!==keys.length)return {ok:false,reason:"Budget keys cannot repeat."};}
 if(ref==="self"&&parts[2])return {ok:false,reason:"RESOLVE self is constant-size; omit the budget."};
 return {ok:true,request:line.trim(),reference:ref};
}
document.querySelectorAll("[data-request]").forEach(el=>el.addEventListener("click",()=>{$("oscarRequest").value=el.dataset.request;$("validateAsk").click()}));
$("validateAsk").addEventListener("click",()=>{const parsed=parseOscarRequest($("oscarRequest").value.trim());set("askResult",parsed.ok?"VALID OSCAR RESOLVE REQUEST\n"+parsed.request+"\n\nThis validates syntax only. It does not prove a peer received or answered it.": "REFUSED\n"+parsed.reason)});
$("saveAsk").addEventListener("click",()=>{const parsed=parseOscarRequest($("oscarRequest").value.trim());if(!parsed.ok){set("askResult","REFUSED\n"+parsed.reason);return}const blob=new Blob([JSON.stringify({protocol:"oscar.resolve/1",request:parsed.request},null,2)],{type:"application/json"});download(blob,"oscar-request.json");set("askResult","Saved oscar-request.json. It is a request file, not a transmitted radio packet.")});
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function refreshPeers(){
 try{const r=await fetch(ANDROID_STATUS,{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);const d=await r.json();peerCount=Number(d.connected_peers||0);set("peerState",peerCount+" connected BLE peer(s)");const rows=Array.isArray(d.peers)?d.peers:[];set("peerList",rows.length?rows.map(p=>String(p.name||p.id||"Nearby peer")).join(" · "):"Peer identities are not exposed by this status endpoint.");return d}
 catch(e){set("peerState","Peer list unavailable");set("peerList",String(e.message||e));throw e}
}
async function connectNode(){
 set("hostState","Checking Android node…");try{const r=await fetch(ANDROID_HEALTH,{cache:"no-store"});if(!r.ok)throw Error("HTTP "+r.status);const d=await r.json();if(d.service!=="lweb-resource-node"||d.status!=="ready")throw Error("Android LWeb node is not ready");set("hostState","Phone node online");set("hostDetail","Node ID "+(d.local_node_id??"unknown")+" · Android LWeb host ready.");await refreshPeers();connectStatusSocket();}catch(e){set("hostState","Phone host unavailable");set("hostDetail",String(e.message||e)+". Open Canoe's Android node host and enable its BLE service first.");}
}
function connectStatusSocket(){if(ws&&ws.readyState<=1)return;try{ws=new WebSocket(STATUS_WS);ws.onopen=()=>set("hostDetail","Phone node connected · listening for node messages.");ws.onmessage=e=>{if(typeof e.data!=="string")return;let m;try{m=JSON.parse(e.data)}catch{return}const text=m.text||m.message||m.body;if(typeof m.audio_base64==="string"&&/^audio\\//.test(String(m.content_type||""))){try{if(recorder?.state==="recording")finishSegment();const raw=atob(m.audio_base64),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));const audio=$("incomingAudio");audio.src=URL.createObjectURL(new Blob([bytes],{type:m.content_type}));audio.hidden=false;audio.play().catch(()=>set("talkDetail","Node audio received. Tap Play in the audio control to hear it."));set("talkDetail","Audio received from "+(m.node_id||m.source||"node"));}catch(e){set("talkDetail","Could not decode node audio: "+String(e.message||e))}}else if(["node_message","oscar_response","lweb_message"].includes(m.type)&&typeof text==="string"&&text.trim())speakIncoming(text,m.node_id||m.source||"node");};ws.onclose=()=>set("hostDetail","Phone node status channel disconnected.");}catch{}}
function speakIncoming(text,from){set("talkDetail","Incoming from "+from+": "+text);if(!active||!window.speechSynthesis)return;window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.onstart=()=>{if(recorder?.state==="recording")finishSegment()};window.speechSynthesis.speak(utterance)}
function pickMime(){for(const t of ["audio/webm;codecs=opus","audio/webm","audio/mp4"])if(window.MediaRecorder?.isTypeSupported?.(t))return t;return ""}
function beginSegment(){if(!active||recorder?.state==="recording")return;chunks=[];mediaMime=pickMime();try{recorder=new MediaRecorder(stream,mediaMime?{mimeType:mediaMime}:undefined);recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data)};recorder.onstop=()=>{const blob=new Blob(chunks,{type:mediaMime||"audio/webm"});if(blob.size>1200){const stamp=new Date().toISOString().replace(/[:.]/g,"-");download(blob,"canoe-voice-"+stamp+(mediaMime.includes("mp4")?".mp4":".webm"));set("transcript","Voice segment saved · "+Math.round(blob.size/1024)+" KB · "+(mediaMime||"browser audio format"));}chunks=[]};recorder.start(200);speechStarted=Date.now();set("talkState","Recording speech");}catch(e){set("talkDetail","Recorder unavailable: "+String(e.message||e))}}
function finishSegment(){if(recorder?.state==="recording"){recorder.stop();set("talkState","Listening");}}
function monitor(){
 if(!active||!analyser)return;const data=new Uint8Array(analyser.fftSize);analyser.getByteTimeDomainData(data);let sum=0;for(const v of data){const n=(v-128)/128;sum+=n*n}const rms=Math.sqrt(sum/data.length);$("level").style.width=Math.min(100,rms*900)+"%";const now=Date.now();
 if(rms>VOICE_THRESHOLD){lastVoice=now;if(!window.speechSynthesis?.speaking)beginSegment()}
 else if(recorder?.state==="recording"&&now-lastVoice>SILENCE_MS&&now-speechStarted>MIN_SEGMENT_MS)finishSegment();
 raf=requestAnimationFrame(monitor);
}
async function startTalk(){
 if(active)return;if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){set("talkDetail","This browser does not support microphone recording.");return}
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});context=new AudioContext();await context.resume();source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=1024;source.connect(analyser);active=true;$("startTalk").disabled=true;$("stopTalk").disabled=false;set("talkState","Listening automatically");set("talkDetail","Hands-free is on. Speak normally; silence closes and saves each audio file.");connectStatusSocket();monitor()}
 catch(e){set("talkDetail","Microphone permission or audio setup failed: "+String(e.message||e))}
}
function stopTalk(){active=false;cancelAnimationFrame(raf);finishSegment();stream?.getTracks().forEach(t=>t.stop());stream=null;context?.close();context=null;source=null;analyser=null;window.speechSynthesis?.cancel();$("startTalk").disabled=false;$("stopTalk").disabled=true;set("talkState","Off");$("level").style.width="0%";set("talkDetail","Hands-free is off. Saved voice segments remain on this device.")}
$("connect").addEventListener("click",connectNode);$("refresh").addEventListener("click",()=>refreshPeers().catch(()=>{}));$("startTalk").addEventListener("click",startTalk);$("stopTalk").addEventListener("click",stopTalk);window.addEventListener("beforeunload",stopTalk);
