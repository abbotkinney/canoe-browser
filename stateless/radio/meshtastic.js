// Canoe <-> your own stock Meshtastic node, no transparent mode and no firmware change.
// Canoe talks to the node the way the Meshtastic app does (Bluetooth or USB serial), and
// sends codex batches as ordinary packets on private port 256. Every stock node relays them
// (rebroadcast mode ALL is the default); only L-Web nodes read them.
// Formats follow meshtastic/protobufs mesh.proto; tests check bytes against the official library.
import { makeCodex } from "./codex.js";

export const PRIVATE_APP = 256;
export const BROADCAST = 0xffffffff;
export const MAX_PAYLOAD = 233;                 // Meshtastic Data.payload limit
export const BLE = {
  service: "6ba1b218-15a8-461f-9fa8-5dcae273eafd",
  toRadio: "f75c76d2-129e-4dad-a1dd-7866124401e7",
  fromRadio: "2c55e69e-4993-11ed-b878-0242ac120002",
  fromNum: "ed9da18c-a800-4f66-a670-aa7547e34453",
};
const START1 = 0x94, START2 = 0xc3;

// ---- minimal protobuf ----
function varint(n, out) { n = Number(n); while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); }
function key(field, wire, out) { varint(field * 8 + wire, out); }
function fixed32(v, out) { out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
function bytesField(field, b, out) { key(field, 2, out); varint(b.length, out); for (const x of b) out.push(x); }

export function encodeData(portnum, payload) { const o = []; key(1, 0, o); varint(portnum, o); bytesField(2, payload, o); return o; }
export function encodeToRadioPacket({ payload, to = BROADCAST, channel = 0, id, hopLimit = 3, portnum = PRIVATE_APP }) {
  const p = [];
  key(2, 5, p); fixed32(to >>> 0, p);
  if (channel) { key(3, 0, p); varint(channel, p); }
  bytesField(4, encodeData(portnum, payload), p);
  key(6, 5, p); fixed32(id >>> 0, p);
  key(9, 0, p); varint(hopLimit, p);
  const t = []; bytesField(1, p, t); return Uint8Array.from(t);
}
export function encodeWantConfig(id) { const t = []; key(3, 0, t); varint(id >>> 0, t); return Uint8Array.from(t); }

function* fields(b) {
  let i = 0;
  const rv = () => { let r = 0, m = 1, x; do { x = b[i++]; if (x === undefined) throw Error("truncated"); r += (x & 127) * m; m *= 128; } while (x & 128); return r; };
  while (i < b.length) {
    const k = rv(), f = Math.floor(k / 8), w = k & 7;
    if (w === 0) yield [f, w, rv()];
    else if (w === 2) { const n = rv(); if (i + n > b.length) throw Error("truncated"); yield [f, w, b.subarray(i, i + n)]; i += n; }
    else if (w === 5) { const v = (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0; i += 4; yield [f, w, v]; }
    else if (w === 1) { i += 8; }
    else throw Error("unsupported wire type " + w);
  }
}
// FromRadio -> { packet: { from, to, channel, portnum, payload } } or { other: fieldNumber }
export function decodeFromRadio(bytes) {
  for (const [f, w, v] of fields(bytes)) {
    if (f !== 2 || w !== 2) continue;
    const pkt = { from: 0, to: 0, channel: 0, portnum: null, payload: null };
    for (const [pf, pw, pv] of fields(v)) {
      if (pf === 1 && pw === 5) pkt.from = pv; else if (pf === 2 && pw === 5) pkt.to = pv;
      else if (pf === 3 && pw === 0) pkt.channel = pv;
      else if (pf === 4 && pw === 2) for (const [df, dw, dv] of fields(pv)) { if (df === 1 && dw === 0) pkt.portnum = dv; else if (df === 2 && dw === 2) pkt.payload = dv.slice(); }
    }
    return { packet: pkt };
  }
  return { packet: null };
}

// ---- USB serial framing: 0x94 0xC3 len16 protobuf ----
export function frameSerial(pb) { const o = new Uint8Array(pb.length + 4); o.set([START1, START2, pb.length >> 8, pb.length & 255]); o.set(pb, 4); return o; }
export class SerialDeframer {
  constructor() { this.buf = []; }
  push(chunk) {
    const out = []; for (const x of chunk) this.buf.push(x);
    for (;;) {
      const s = this.buf.findIndex((x, i) => x === START1 && this.buf[i + 1] === START2);
      if (s < 0) { this.buf = this.buf.slice(-1); return out; }   // keep a dangling START1
      if (s > 0) this.buf = this.buf.slice(s);                      // debug text before a frame is skipped
      if (this.buf.length < 4) return out;
      const n = (this.buf[2] << 8) | this.buf[3];
      if (n > 512) { this.buf = this.buf.slice(1); continue; }       // not a real header, resync
      if (this.buf.length < 4 + n) return out;
      out.push(Uint8Array.from(this.buf.slice(4, 4 + n))); this.buf = this.buf.slice(4 + n);
    }
  }
}

// ---- Air adapter ----
export class MeshtasticAdapter {
  constructor({ codexTable, channel = 0, hopLimit = 3 } = {}) {
    this.name = "meshtastic"; this.up = false; this.onframe = () => {}; this.onstate = () => {};
    this.codex = makeCodex(codexTable); this.channel = channel; this.hopLimit = hopLimit;
    this.queue = []; this.timer = null; this.minGapMs = 4000; this.lastSent = 0; this.node = null;
  }
  async connectSerial() {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    this.writer = port.writable.getWriter(); this.write = pb => this.writer.write(frameSerial(pb));
    const reader = port.readable.getReader(), d = new SerialDeframer();
    (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; for (const pb of d.push(value)) this._fromRadio(pb); } } finally { this._down(); } })();
    await this._hello("usb");
  }
  async connectBluetooth() {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [BLE.service] }] });
    const svc = await (await dev.gatt.connect()).getPrimaryService(BLE.service);
    const to = await svc.getCharacteristic(BLE.toRadio), from = await svc.getCharacteristic(BLE.fromRadio), num = await svc.getCharacteristic(BLE.fromNum);
    this.write = pb => to.writeValueWithResponse(pb);
    const drain = async () => { for (;;) { const v = new Uint8Array((await from.readValue()).buffer); if (!v.length) break; this._fromRadio(v); } };
    num.addEventListener("characteristicvaluechanged", () => drain().catch(() => {})); await num.startNotifications();
    dev.addEventListener("gattserverdisconnected", () => this._down());
    await this._hello("bluetooth"); await drain();
  }
  async _hello(via) { await this.write(encodeWantConfig((Math.random() * 0xffffffff) >>> 0)); this.up = true; this.via = via; this.onstate("up:" + via); }
  _down() { this.up = false; this.onstate("down"); }
  _fromRadio(pb) {
    let m; try { m = decodeFromRadio(pb); } catch { return; }
    const p = m.packet; if (!p || p.portnum !== PRIVATE_APP || !p.payload) return;
    const d = this.codex.decode(p.payload);
    for (const it of d.items) if (it.profile === "rp13-v1") this.onframe(it.payload, this.name, { from: p.from });
  }
  // Frames queue for a moment so several share one radio packet (the airtime win).
  // Be polite to the mesh: at most one packet every few seconds from this phone.
  async _pace() { const wait = this.lastSent + this.minGapMs - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); this.lastSent = Date.now(); }
  send(frames) { if (!this.up) return; this.queue.push(...frames); if (!this.timer) this.timer = setTimeout(() => this._flush(), 150); }
  async _flush() {
    this.timer = null;
    const per = Math.floor((MAX_PAYLOAD - 1) / 14);
    while (this.queue.length) {
      const batch = this.codex.encode(this.queue.splice(0, per).map(f => ["rp13-v1", f]));
      await this._pace();
      await this.write(encodeToRadioPacket({ payload: batch, channel: this.channel, hopLimit: this.hopLimit, id: (Math.random() * 0xffffffff) >>> 0 }));
    }
  }
}
