// Canoe <-> your own MeshCore companion radio (Bluetooth or USB), no firmware change.
// Codex batches travel as MeshCore channel datagrams (CMD_SEND_CHANNEL_DATA, flood),
// on the "#lweb" hashtag channel. Anyone can join it; that's the trust-first default.
// Formats follow docs.meshcore.io/companion_protocol and meshcore.js; tests check bytes against meshcore.js.
import { makeCodex } from "./codex.js";

export const UART = { service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e", rx: "6e400002-b5a3-f393-e0a9-e50e24dcca9e", tx: "6e400003-b5a3-f393-e0a9-e50e24dcca9e" };
export const CMD = { APP_START: 0x01, SYNC_NEXT: 0x0a, DEVICE_QUERY: 0x16, GET_CHANNEL: 0x1f, SET_CHANNEL: 0x20, SEND_CHANNEL_DATA: 0x3e };
export const RESP = { OK: 0x00, ERR: 0x01, SELF_INFO: 0x05, NO_MORE: 0x0a, DEVICE_INFO: 0x0d, CHANNEL_INFO: 0x12, CHANNEL_DATA_RECV: 0x1b, MSG_WAITING: 0x83 };
export const DATA_TYPE_LWEB = 0xff4c;          // testing range (0xFF00-0xFFFE), "L"; register a real ID later
export const MAX_PAYLOAD = 165;                 // MAX_GROUP_DATA_LENGTH, radio-side limit
export const CHANNEL_NAME = "#lweb";

export const appStart = (name = "canoe") => Uint8Array.from([CMD.APP_START, 1, 0, 0, 0, 0, 0, 0, ...new TextEncoder().encode(name)]);
export const deviceQuery = (ver = 3) => Uint8Array.from([CMD.DEVICE_QUERY, ver]);
export const getChannel = idx => Uint8Array.from([CMD.GET_CHANNEL, idx]);
export const syncNext = () => Uint8Array.from([CMD.SYNC_NEXT]);
export function setChannel(idx, name, secret16) {
  const o = new Uint8Array(50); o[0] = CMD.SET_CHANNEL; o[1] = idx;
  const n = new TextEncoder().encode(name).slice(0, 31); o.set(n, 2); o.set(secret16, 34); return o;
}
export function sendChannelData(idx, payload, dataType = DATA_TYPE_LWEB) {
  if (payload.length > MAX_PAYLOAD) throw Error("MeshCore channel datagrams carry at most 165 bytes");
  const o = new Uint8Array(5 + payload.length); o.set([CMD.SEND_CHANNEL_DATA, idx, 0xff, dataType & 255, dataType >> 8]); o.set(payload, 5); return o;
}
export async function hashtagSecret(name) {   // first 16 bytes of sha256("#name"), per the MeshCore docs
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name))).slice(0, 16);
}
export function parseChannelInfo(f) {
  if (f[0] !== RESP.CHANNEL_INFO || f.length < 50) return null;
  const raw = f.subarray(2, 34), end = raw.indexOf(0);
  return { idx: f[1], name: new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end)), secret: f.slice(34, 50) };
}
export function parseChannelData(f) {
  if (f[0] !== RESP.CHANNEL_DATA_RECV || f.length < 9) return null;
  const n = f[8]; if (9 + n > f.length) return null;
  return { snr: ((f[1] << 24) >> 24) / 4, channel: f[4], pathLen: f[5], dataType: f[6] | (f[7] << 8), payload: f.slice(9, 9 + n) };
}

// USB serial framing: app->radio "<" len16LE frame ; radio->app ">" len16LE frame
export function frameSerial(f) { const o = new Uint8Array(f.length + 3); o.set([0x3c, f.length & 255, f.length >> 8]); o.set(f, 3); return o; }
export class SerialDeframer {
  constructor() { this.buf = []; }
  push(chunk) {
    const out = []; for (const x of chunk) this.buf.push(x);
    while (this.buf.length >= 3) {
      if (this.buf[0] !== 0x3e && this.buf[0] !== 0x3c) { this.buf.shift(); continue; }
      const n = this.buf[1] | (this.buf[2] << 8); if (!n) { this.buf.shift(); continue; }
      if (this.buf.length < 3 + n) break;
      out.push(Uint8Array.from(this.buf.slice(3, 3 + n))); this.buf = this.buf.slice(3 + n);
    }
    return out;
  }
}

export class MeshCoreAdapter {
  constructor({ codexTable } = {}) {
    this.name = "meshcore"; this.up = false; this.onframe = () => {}; this.onstate = () => {};
    this.codex = makeCodex(codexTable); this.queue = []; this.timer = null; this.minGapMs = 4000; this.lastSent = 0; this.waiters = []; this.channel = null;
  }
  async connectSerial() {
    const port = await navigator.serial.requestPort(); await port.open({ baudRate: 115200 });
    const w = port.writable.getWriter(); this.write = f => w.write(frameSerial(f));
    const r = port.readable.getReader(), d = new SerialDeframer();
    (async () => { try { for (;;) { const { value, done } = await r.read(); if (done) break; for (const f of d.push(value)) this._frame(f); } } finally { this._down(); } })();
    await this._setup("usb");
  }
  async connectBluetooth() {
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [UART.service] }] });
    const svc = await (await dev.gatt.connect()).getPrimaryService(UART.service);
    const rx = await svc.getCharacteristic(UART.rx), tx = await svc.getCharacteristic(UART.tx);
    tx.addEventListener("characteristicvaluechanged", e => this._frame(new Uint8Array(e.target.value.buffer)));
    await tx.startNotifications(); this.write = f => rx.writeValueWithResponse(f);
    dev.addEventListener("gattserverdisconnected", () => this._down());
    await this._setup("bluetooth");
  }
  _await(code, ms = 5000) { return new Promise((res, rej) => { const t = setTimeout(() => rej(Error("timeout")), ms); this.waiters.push({ code, res: f => { clearTimeout(t); res(f); } }); }); }
  async _cmd(f, code) { const p = this._await(code); await this.write(f); return p; }
  async _setup(via) {
    await this._cmd(appStart(), RESP.SELF_INFO);
    const info = await this._cmd(deviceQuery(), RESP.DEVICE_INFO), max = info[3] || 8;
    let free = null;
    for (let i = 0; i < max && this.channel === null; i++) {
      const c = parseChannelInfo(await this._cmd(getChannel(i), RESP.CHANNEL_INFO).catch(() => new Uint8Array()));
      if (!c) continue;
      if (c.name === CHANNEL_NAME) this.channel = i;
      else if (free === null && !c.name && c.secret.every(x => !x)) free = i;
    }
    if (this.channel === null) {
      if (free === null) throw Error("no free channel slot on the radio for #lweb");
      await this._cmd(setChannel(free, CHANNEL_NAME, await hashtagSecret(CHANNEL_NAME)), RESP.OK); this.channel = free;
    }
    this.up = true; this.via = via; this.onstate("up:" + via + " #lweb slot " + this.channel);
    this.write(syncNext());
  }
  _down() { this.up = false; this.onstate("down"); }
  _frame(f) {
    const w = this.waiters.findIndex(x => x.code === f[0] || f[0] === RESP.ERR);
    if (w >= 0 && f[0] !== RESP.CHANNEL_DATA_RECV && f[0] !== RESP.MSG_WAITING) { this.waiters.splice(w, 1)[0].res(f); return; }
    if (f[0] === RESP.MSG_WAITING) { this.write(syncNext()); return; }
    const m = parseChannelData(f); if (!m) return;
    this.write(syncNext());                                   // keep draining the queue
    if (m.dataType !== DATA_TYPE_LWEB || m.channel !== this.channel) return;
    for (const it of this.codex.decode(m.payload).items) if (it.profile === "rp13-v1") this.onframe(it.payload, this.name, { snr: m.snr });
  }
  // Be polite to the mesh: at most one packet every few seconds from this phone.
  async _pace() { const wait = this.lastSent + this.minGapMs - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); this.lastSent = Date.now(); }
  send(frames) { if (!this.up) return; this.queue.push(...frames); if (!this.timer) this.timer = setTimeout(() => this._flush(), 150); }
  async _flush() {
    this.timer = null; const per = Math.floor((MAX_PAYLOAD - 1) / 14);   // 11 frames per datagram
    while (this.queue.length) {
      await this._pace();
      await this.write(sendChannelData(this.channel, this.codex.encode(this.queue.splice(0, per).map(f => ["rp13-v1", f]))));
    }
  }
}
