// Receive-only path listener for the map. Connects to YOUR OWN MeshCore companion or Meshtastic
// node (USB or Bluetooth, only when you tap) and turns what it hears into path records.
// It never transmits on air and never asks a third-party node for anything: no MeshCore trace,
// no Meshtastic traceroute request, no channel writes. The only bytes it writes go to your own
// radio over the cable/BLE link (MeshCore: APP_START, DEVICE_QUERY, GET_CHANNEL, SYNC_NEXT;
// Meshtastic: want_config), exactly what the official phone apps send to read messages.
import { MeshCoreAdapter, RESP, appStart, deviceQuery, getChannel, syncNext, parseChannelInfo, hashtagSecret, CHANNEL_NAME, DATA_TYPE_LWEB } from "./meshcore.js";
import { MeshtasticAdapter } from "./meshtastic.js";
import { BandWatcher, bandTag } from "./mt-band.js";
import { makeCodex } from "./codex.js";
import { withPathProfile, unpackBatch, hop, makeRecord } from "./path-record.js";
import { MeshCoreIngest, MC, decodeFromRadioFull, recordFromMeshtastic, recordsFromTraceroute, mergeCarried, TRACEROUTE_APP, PRIVATE_APP } from "./path-ingest.js";

export const sessionId = () => crypto.getRandomValues(new Uint8Array(4));   // per page load, never stored

export class PathListener {
  constructor({ codexTable, onrecord = () => {}, onstate = () => {}, onband = () => {}, self = sessionId() } = {}) {
    this.codex = makeCodex(withPathProfile(codexTable)); this.onstate = onstate; this.self = self; this.onband = onband;
    // Meshtastic band (region, preset, MHz) read from the want_config stream; every Meshtastic record is tagged with it.
    this.band = null; this.bands = new BandWatcher(b => { this.band = b; this.onband(b); });
    this.onrecord = r => onrecord(r && r.carrier === "meshtastic" ? { ...r, band: this.band ? bandTag(this.band) : null } : r);
    this.mc = new MeshCoreIngest({ self, onpath: r => this.onrecord({ ...r, carrier: "meshcore" }) }); this.radio = null;
  }
  async lwebChannelHash() { const s = await hashtagSecret(CHANNEL_NAME); return new Uint8Array(await crypto.subtle.digest("SHA-256", s))[0]; }
  /** One companion frame (MeshCore) or one FromRadio protobuf (Meshtastic). Same path the radio uses. */
  feed(carrier, f, now = Date.now()) {
    if (carrier === "meshcore") {
      const r = this.mc.push(f, now);
      if (r?.kind === "mc-lweb" && r.channelData.dataType === DATA_TYPE_LWEB) {
        const u = unpackBatch(this.codex, r.channelData.payload), me = hop({ carrier: "canoe", id: this.self, tMs: 0, snr: r.q.snr, rssi: r.q.rssi ?? null });
        const t0 = Math.floor(now / 1000);
        const rec = u.record ? mergeCarried(u.record, r.carrierHops, hop({ ...me, carrier: "canoe", id: this.self, tMs: u.record.t0 != null ? now - u.record.t0 * 1000 : null }))
                             : makeRecord({ t0, hops: [...r.carrierHops, me] });
        this.onrecord({ kind: "mc-lweb", carrier: "meshcore", record: rec, frames: u.frames.length });
      }
      return r;
    }
    if (carrier === "meshtastic") {
      if (this.bands.push(f)) return null;                                    // config / channel frames: read-only band info
      let p; try { p = decodeFromRadioFull(f).packet; } catch { return null; }
      if (!p || !p.decoded || p.viaMqtt) return null;                          // MQTT-bridged packets were not heard over RF here
      const base = recordFromMeshtastic(p, { self: this.self, now });
      if (p.decoded.portnum === PRIVATE_APP) {
        const u = unpackBatch(this.codex, p.decoded.payload);
        if (u.record) { const leg = base.record.hops.slice(1, -1), last = base.record.hops.at(-1);
          this.onrecord({ kind: "mt-lweb", carrier: "meshtastic", record: mergeCarried(u.record, leg, hop({ carrier: "canoe", id: this.self, tMs: u.record.t0 != null ? now - u.record.t0 * 1000 : null, snr: last.snr, rssi: last.rssi })), frames: u.frames.length });
          return base; }
      }
      this.onrecord({ ...base, carrier: "meshtastic" });
      if (p.decoded.portnum === TRACEROUTE_APP) for (const t of recordsFromTraceroute(p, { now })) this.onrecord({ ...t, carrier: "meshtastic" });
      return base;
    }
    return null;
  }
  async start(carrier, via) {
    if (this.radio) throw Error("already listening");
    const self = this;
    if (carrier === "meshcore") {
      const a = new MeshCoreAdapter({ codexTable: { version: 1, profiles: [] } });
      a.send = () => {};                                                     // receive-only: no air transmit, ever
      a._setup = async function (v) {                                        // read-only setup: no SET_CHANNEL
        await this._cmd(appStart("canoe-map"), RESP.SELF_INFO);
        const info = await this._cmd(deviceQuery(), RESP.DEVICE_INFO), max = info[3] || 8;
        for (let i = 0; i < max; i++) { const c = parseChannelInfo(await this._cmd(getChannel(i), RESP.CHANNEL_INFO).catch(() => new Uint8Array())); if (c?.name === CHANNEL_NAME) { this.channel = i; break; } }
        this.up = true; this.via = v; this.onstate("listening:" + v); this.write(syncNext());
      };
      a._frame = function (f) {
        const w = this.waiters.findIndex(x => x.code === f[0] || f[0] === RESP.ERR);
        if (w >= 0 && f[0] !== RESP.CHANNEL_DATA_RECV && f[0] !== RESP.MSG_WAITING && f[0] !== MC.PUSH_LOG_RX_DATA) { this.waiters.splice(w, 1)[0].res(f); return; }
        if (f[0] === RESP.MSG_WAITING || f[0] === RESP.CHANNEL_DATA_RECV) this.write(syncNext());
        self.feed("meshcore", f);
      };
      this.mc.channelHash = await this.lwebChannelHash();
      this.radio = a;
    } else if (carrier === "meshtastic") {
      const a = new MeshtasticAdapter({ codexTable: { version: 1, profiles: [] } });
      a.send = () => {}; a._fromRadio = pb => self.feed("meshtastic", pb);
      this.radio = a;
    } else throw Error("unknown carrier");
    this.radio.onstate = s => this.onstate(s);
    try { await (via === "usb" ? this.radio.connectSerial() : this.radio.connectBluetooth()); }
    catch (e) { this.radio = null; throw e; }
  }
  stop() { this.radio = null; this.onstate("off"); }
}
