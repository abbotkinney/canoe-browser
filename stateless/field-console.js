/* Canoe field console: real endpoint probes and canonical RP13 fax framing. */
const $ = (id) => document.getElementById(id);
const RELAY = "https://lweb-topology-relay.onrender.com/healthz";
const LOCAL_WS = "ws://127.0.0.1:8765";
const ANDROID_HEALTH = "http://127.0.0.1:8765/v1/health";
const ANDROID_STATUS = "http://127.0.0.1:8766/v1/status";
const ANDROID_SEND = "http://127.0.0.1:8766/v1/rp13/send";
const TABLE_HASH = 0xed5de7e1;
let localSocket = null;
let statusSocket = null;
let localMode = null;
let androidBlePeers = 0;
let installPrompt = null;
let faxFramebuffer = null;

export function packHello(nodeId, uptimeSeconds = 0) {
  if (!Number.isInteger(nodeId) || nodeId < 1 || nodeId > 65534) throw new RangeError("node ID must be 1..65534");
  const frame = new Uint8Array(13), view = new DataView(frame.buffer);
  frame[0] = 0x01; view.setUint16(1, nodeId); view.setUint16(3, 0x0004);
  view.setUint32(5, TABLE_HASH); view.setUint32(9, uptimeSeconds >>> 0);
  return frame;
}
export function packFaxDelta(row, xorMask) {
  if (!Number.isInteger(row) || row < 0 || row > 59) throw new RangeError("fax row must be 0..59");
  const mask = Uint8Array.from(xorMask ?? []);
  if (mask.length !== 10) throw new RangeError("fax row mask must be 10 bytes");
  const frame = new Uint8Array(13); frame[0] = 0x12;
  new DataView(frame.buffer).setUint16(1, row); frame.set(mask, 3); return frame;
}
export function buildFaxTransfer(framebuffer, nodeId, uptimeSeconds = 0) {
  const target = Uint8Array.from(framebuffer ?? []);
  if (target.length !== 600) throw new RangeError("fax framebuffer must be 600 bytes");
  const frames = [packHello(nodeId, uptimeSeconds)];
  for (let row = 0; row < 60; row++) frames.push(packFaxDelta(row, target.slice(row * 10, row * 10 + 10)));
  return frames;
}
export function imageDataToFramebuffer(imageData, threshold = 128) {
  if (!imageData || imageData.width !== 80 || imageData.height !== 60 || imageData.data.length !== 80 * 60 * 4) throw new RangeError("expected 80x60 RGBA image data");
  const out = new Uint8Array(600);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 80; x++) {
    const p = (y * 80 + x) * 4, gray = Math.round(.299 * imageData.data[p] + .587 * imageData.data[p + 1] + .114 * imageData.data[p + 2]);
    if (gray >= threshold && imageData.data[p + 3] >= 128) out[y * 10 + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return out;
}
function setStatus(id, text, ok = null) {
  const el = $(id); if (!el) return; el.textContent = text;
  el.classList.toggle("status-ok", ok === true); el.classList.toggle("status-bad", ok === false);
}
function isTailnetIpv4(value) {
  const parts = String(value || "").trim().split(".");
  if (parts.length !== 4 || parts.some(p => !/^\d{1,3}$/.test(p))) return false;
  const n = parts.map(Number);
  return n.every(x => x >= 0 && x <= 255) && n[0] === 100 && n[1] >= 64 && n[1] <= 127;
}
function setFaxEnabled() {
  if (!$("fax-send")) return;
  const ready = localMode === "android" ? androidBlePeers > 0 : localMode === "desktop" && localSocket && localSocket.readyState === WebSocket.OPEN;
  $("fax-send").disabled = !faxFramebuffer || !ready;
  if ($("fax-verify")) $("fax-verify").disabled = !faxFramebuffer || !isTailnetIpv4($("fax-receiver-ip")?.value);
}
function applySkin(value) {
  const skin = ["quiet", "sunlight", "lweb"].includes(value) ? value : "quiet";
  document.body.dataset.skin = skin; if ($("skin")) $("skin").value = skin;
  try { localStorage.setItem("canoe.skin.v1", skin); } catch {}
}
async function probeRelay() {
  setStatus("relay-status", "Checking relay…");
  $("probe-detail").textContent = RELAY;
  try {
    const response = await fetch(RELAY, {cache:"no-store", headers:{accept:"application/json"}});
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    const text = data.hostConnected ? "Relay online · host connected" : "Relay online · no radio host attached";
    setStatus("relay-status", text, true);
    $("probe-detail").textContent = JSON.stringify(data);
  } catch (error) {
    try {
      const opaque = await fetch(RELAY, {mode:"no-cors", cache:"no-store"});
      if (opaque.type === "opaque") {
        setStatus("relay-status", "Relay reachable · status restricted", true);
        $("probe-detail").textContent = "The endpoint accepted a browser request, but its JSON health details are not readable until the relay CORS deployment is active.";
        return;
      }
    } catch {}
    setStatus("relay-status", "Relay unreachable", false);
    $("probe-detail").textContent = String(error.message || error);
  }
}
async function refreshAndroidStatus() {
  const response = await fetch(ANDROID_STATUS, {cache:"no-store"});
  if (!response.ok) throw new Error("BLE status HTTP " + response.status);
  const data = await response.json();
  androidBlePeers = Number(data.connected_peers || 0);
  setStatus("radio-status", "Android LWeb host · " + androidBlePeers + " BLE peer(s) · " + Number(data.pending_frames ?? data.queued_frames ?? 0) + " pending", androidBlePeers > 0);
  setFaxEnabled();
  return data;
}
async function connectLocalNode() {
  setStatus("radio-status", "Checking Android LWeb host…");
  try {
    const response = await fetch(ANDROID_HEALTH, {cache:"no-store"});
    if (!response.ok) throw new Error("Android host HTTP " + response.status);
    const health = await response.json();
    if (health.service === "lweb-resource-node" && health.status === "ready") {
      if (Number.isInteger(Number(health.local_node_id)) && Number(health.local_node_id) >= 1 && Number(health.local_node_id) <= 65534) $("fax-node").value = String(health.local_node_id);
      localMode = "android";
      try {
        const nativeStatus = await refreshAndroidStatus();
        $("probe-detail").textContent = "Native Android LWeb host connected. BLE peers: " + nativeStatus.connected_peers + ". Loopback send bridge active.";
      } catch (bridgeError) {
        androidBlePeers = 0;
        setStatus("radio-status", "Android host online · BLE bridge unavailable", false);
        $("probe-detail").textContent = "The LWeb host answered, but its native BLE send bridge did not: " + String(bridgeError.message || bridgeError);
      }
      setFaxEnabled();
      return;
    }
  } catch (androidError) {
    $("probe-detail").textContent = "Android loopback host not detected: " + String(androidError.message || androidError) + ". Trying desktop RP13 bus…";
  }
  localMode = "desktop";
  if (!localSocket || localSocket.readyState === WebSocket.CLOSED) {
    try {
      localSocket = new WebSocket(LOCAL_WS); localSocket.binaryType = "arraybuffer";
      localSocket.onopen = () => { setStatus("radio-status", "Desktop RP13 binary bus connected", true); setFaxEnabled(); };
      localSocket.onerror = () => { setStatus("radio-status", "Local RP13 bus unavailable", false); setFaxEnabled(); };
      localSocket.onclose = () => { setStatus("radio-status", "Local RP13 bus disconnected", false); setFaxEnabled(); };
      localSocket.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) $("probe-detail").textContent = "Binary response " + event.data.byteLength + " bytes";
      };
    } catch (error) { setStatus("radio-status", "Local bridge unavailable", false); $("probe-detail").textContent = String(error.message || error); }
  }
  if (!statusSocket || statusSocket.readyState === WebSocket.CLOSED) {
    try {
      statusSocket = new WebSocket("ws://127.0.0.1:8767");
      statusSocket.onopen = () => { $("probe-detail").textContent = "Desktop binary RP13 bus and separate link-status channel connected."; };
      statusSocket.onmessage = (event) => {
        if (typeof event.data !== "string") return;
        let message; try { message = JSON.parse(event.data); } catch { return; }
        if (message?.type === "lora_queued") setStatus("fax-status", "Queued frame for radio peer " + message.destination + " · queue depth " + message.queue_depth, true);
        else if (message?.type === "lora_ack") setStatus("fax-status", "Radio ACK from peer " + message.destination + " · sequence " + message.sequence + " · remaining queue " + message.remaining, true);
        else if (message?.type === "lora_delivery_failed") setStatus("fax-status", "Radio delivery failed for peer " + message.destination + " · sequence " + message.sequence, false);
        else if (message?.type === "lora_no_peers") setStatus("fax-status", "No radio peers have been discovered. Fax is not being transmitted.", false);
        else if (message?.type === "lora_unavailable") setStatus("fax-status", "Local bus has no active LoRa gateway. " + message.reason, false);
        else if (message?.type === "lora_queue_rejected") setStatus("fax-status", "Radio queue rejected peer " + message.destination + ": " + message.reason, false);
        $("probe-detail").textContent = JSON.stringify(message);
      };
      statusSocket.onerror = () => { $("probe-detail").textContent = "Desktop binary bus connected; status channel unavailable."; };
    } catch (error) { $("probe-detail").textContent = "Status channel failed: " + String(error.message || error); }
  }
}
async function loadFaxImage(file) {
  if (!file) return;
  const url = URL.createObjectURL(file), image = new Image();
  try {
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
    const canvas=$("fax-preview"), ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="#000";ctx.fillRect(0,0,80,60);
    const sourceRatio=image.width/image.height,targetRatio=4/3;
    let sx=0,sy=0,sw=image.width,sh=image.height;
    if(sourceRatio>targetRatio){sw=Math.floor(image.height*targetRatio);sx=Math.floor((image.width-sw)/2);}
    else{sh=Math.floor(image.width/targetRatio);sy=Math.floor((image.height-sh)/2);}
    ctx.drawImage(image,sx,sy,sw,sh,0,0,80,60);
    const data=ctx.getImageData(0,0,80,60);faxFramebuffer=imageDataToFramebuffer(data);
    const rgba=ctx.getImageData(0,0,80,60);for(let i=0;i<rgba.data.length;i+=4){const on=(faxFramebuffer[(i/4/8)|0]&(0x80>>((i/4)%8)))!==0;rgba.data[i]=on?255:0;rgba.data[i+1]=on?255:0;rgba.data[i+2]=on?255:0;rgba.data[i+3]=255;}ctx.putImageData(rgba,0,0);
    setStatus("fax-status","Image converted to 600 bytes. 61 RP13 frames ready; connect the local bridge to send.",true);
  } catch(error) {faxFramebuffer=null;setStatus("fax-status","Image conversion failed: "+String(error.message||error),false);}
  finally {URL.revokeObjectURL(url);setFaxEnabled();}
}
async function verifyFaxReceipt() {
  const host = String($("fax-receiver-ip")?.value || "").trim();
  if (!faxFramebuffer || !isTailnetIpv4(host)) {
    setStatus("fax-receipt-status", "Enter a valid receiver Tailscale IPv4 address (100.64.0.0/10).", false);
    return;
  }
  setStatus("fax-receipt-status", "Checking receiver resource catalog…");
  try {
    const response = await fetch("http://" + host + ":8765/v1/catalog", {cache:"no-store"});
    if (!response.ok) throw new Error("Receiver HTTP " + response.status);
    const catalog = await response.json();
    const nodeId = Number($("fax-node").value);
    const name = "lweb://venice/fax/" + nodeId + "/latest.bin";
    const resource = (catalog.resources || []).find(item => item.name === name);
    if (!resource) {
      setStatus("fax-receipt-status", "Receiver is reachable, but it has not published " + name, false);
      return;
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", faxFramebuffer));
    const expected = Array.from(digest, b => b.toString(16).padStart(2,"0")).join("");
    if (String(resource.cid).toLowerCase() !== expected) {
      setStatus("fax-receipt-status", "Receiver published a fax resource, but its CID does not match this image. Expected " + expected + " · received " + resource.cid, false);
      return;
    }
    setStatus("fax-receipt-status", "VERIFIED: receiver published the exact 600-byte framebuffer · CID " + expected + " · revision " + resource.revision, true);
  } catch (error) {
    setStatus("fax-receipt-status", "Receiver check failed: " + String(error.message || error) + ". Confirm both devices are on the same Tailscale network.", false);
  }
}
async function sendFax() {
  if (!faxFramebuffer) return;
  const nodeId = Number($("fax-node").value);
  let frames;
  try { frames = buildFaxTransfer(faxFramebuffer, nodeId, Math.floor(Date.now()/1000)); }
  catch (error) { setStatus("fax-status", String(error.message || error), false); return; }
  $("fax-send").disabled = true;
  try {
    if (localMode === "android") {
      const before = await refreshAndroidStatus();
      if (androidBlePeers < 1) throw new Error("No connected BLE peers. Fax not sent.");
      let expectedWrites = 0;
      for (let i = 0; i < frames.length; i++) {
        const response = await fetch(ANDROID_SEND, {method:"POST", headers:{"Content-Type":"application/octet-stream"}, body:frames[i]});
        const result = await response.json();
        if (!response.ok || result.accepted !== true) throw new Error(result.error || "Native BLE bridge rejected frame " + (i + 1));
        expectedWrites += Number(result.queued_peers || 0);
        setStatus("fax-status", "Queued RP13 frame " + (i + 1) + "/61 to " + result.queued_peers + " BLE peer(s)…", true);
      }
      let after = await refreshAndroidStatus();
      for (let poll = 0; poll < 60 && Number(after.pending_frames ?? after.queued_frames ?? 0) > 0; poll++) {
        await new Promise(resolve => setTimeout(resolve, 250));
        after = await refreshAndroidStatus();
      }
      const successfulWrites = after.gatt_write_successes - before.gatt_write_successes;
      const failedWrites = after.gatt_write_failures - before.gatt_write_failures;
      const complete = Number(after.pending_frames ?? after.queued_frames ?? 0) === 0 && successfulWrites >= expectedWrites && failedWrites === 0;
      setStatus("fax-status", (complete ? "GATT transport accepted " : "GATT transport incomplete: ") + successfulWrites + "/" + expectedWrites + " frame writes · failures " + failedWrites + " · pending " + Number(after.pending_frames ?? after.queued_frames ?? 0) + ". Verify the receiver CID below to prove image reconstruction.", complete);
    } else if (localMode === "desktop" && localSocket && localSocket.readyState === WebSocket.OPEN) {
      for (let i = 0; i < frames.length; i++) {
        if (localSocket.readyState !== WebSocket.OPEN) throw new Error("Local bus disconnected at frame " + i);
        localSocket.send(frames[i]);
        setStatus("fax-status", "Submitting RP13 frame " + (i + 1) + "/61 to desktop bus…", true);
        await new Promise(resolve => setTimeout(resolve, 8));
      }
      setStatus("fax-status", "61 frames submitted to desktop bus. Wait for radio ACK events and receiver-side resource verification.", true);
    } else {
      throw new Error("Connect an Android BLE host or desktop RP13 bus before sending.");
    }
  } catch (error) {
    setStatus("fax-status", "Fax handoff stopped: " + String(error.message || error), false);
  } finally { setFaxEnabled(); }
}
function init() {
  try { applySkin(localStorage.getItem("canoe.skin.v1") || "quiet"); } catch { applySkin("quiet"); }
  $("skin")?.addEventListener("change",e=>applySkin(e.target.value));
  $("probe-relay")?.addEventListener("click",probeRelay);
  $("connect-node")?.addEventListener("click",connectLocalNode);
  $("fax-image")?.addEventListener("change",e=>loadFaxImage(e.target.files?.[0]));
  $("fax-send")?.addEventListener("click",sendFax);
  $("fax-verify")?.addEventListener("click",verifyFaxReceipt);
  $("fax-receiver-ip")?.addEventListener("input",setFaxEnabled);
  window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;if($("install"))$("install").hidden=false;});
  $("install")?.addEventListener("click",async()=>{if(!installPrompt)return;installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$("install").hidden=true;});
}
if (typeof document !== "undefined") { if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init(); }
