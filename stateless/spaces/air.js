// Air: one frame, many adapters. Canoe sends a canonical 13-byte RP-13 frame to every
// adapter that is up, and every adapter hands frames it hears back the same way.
// Adapters today: sound (speaker + microphone, no internet) and a Ghost hub v3 socket.
// A radio adapter (LoRa, BLE) plugs in with the same three methods: up, send, onframe.
import { modulate, Demodulator } from "../chirp/modem.js";

export class SoundAdapter {
  constructor() { this.name = "sound"; this.up = false; this.busy = false; this.queue = []; this.onframe = () => {}; this.onlevel = () => {}; }
  async start() {
    this.ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = this.ctx.createMediaStreamSource(stream), proc = this.ctx.createScriptProcessor(4096, 1, 1);
    this.demod = new Demodulator(this.ctx.sampleRate);
    proc.onaudioprocess = e => {
      const x = e.inputBuffer.getChannelData(0);
      let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v)); this.onlevel(pk);
      if (this.busy) return;                                   // never hear our own voice
      for (const f of this.demod.push(x)) this.onframe(f, this.name);
    };
    src.connect(proc); proc.connect(this.ctx.destination);
    this.up = true;
  }
  send(frames) { if (!this.up) return; this.queue.push(...frames); if (!this.busy) this._drain(); }
  async _drain() {
    this.busy = true;
    while (this.queue.length) {
      const batch = this.queue.splice(0, 24), rate = this.ctx.sampleRate, gap = Math.round(rate * 0.06);
      const parts = batch.map(f => modulate(f, rate, 0.9));
      const n = parts.reduce((a, p) => a + p.length + gap, gap), buf = this.ctx.createBuffer(1, n, rate), ch = buf.getChannelData(0);
      let o = gap; for (const p of parts) { ch.set(p, o); o += p.length + gap; }
      const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.ctx.destination);
      await new Promise(res => { s.onended = res; s.start(); });
    }
    await new Promise(r => setTimeout(r, 250));
    this.demod = new Demodulator(this.ctx.sampleRate);
    this.busy = false;
  }
}

export class HubAdapter {
  constructor(url, token) { this.name = "hub"; this.url = url; this.token = token; this.up = false; this.onframe = () => {}; this.onstate = () => {}; }
  start() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url); ws.binaryType = "arraybuffer";
      ws.onopen = () => ws.send(JSON.stringify({ hello: "canoe-spaces", auth: this.token || "", rp13: true }));
      ws.onerror = () => reject(Error("hub unreachable"));
      ws.onclose = () => { this.up = false; this.onstate("closed"); };
      ws.onmessage = ev => {
        if (typeof ev.data === "string") {
          let m; try { m = JSON.parse(ev.data); } catch { return; }
          if (!this.up && (m.welcome || m.mode || m.rp13_id !== undefined)) { this.ws = ws; this.up = true; this.mode = m.mode; this.onstate(m.mode === "tx" ? "tx" : "listen"); resolve(m); }
          return;
        }
        const f = new Uint8Array(ev.data); if (f.length === 13) this.onframe(f, this.name);
      };
    });
  }
  send(frames) { if (this.up) for (const f of frames) this.ws.send(f); }
  stop() { this.ws?.close(); }
}

export class Air {
  constructor() { this.adapters = []; this.onframe = () => {}; }
  add(a) { a.onframe = (f, via) => this.onframe(f, via); this.adapters.push(a); return a; }
  send(frames) { for (const a of this.adapters) if (a.up) a.send(frames); }
  get up() { return this.adapters.filter(a => a.up).map(a => a.name); }
}
