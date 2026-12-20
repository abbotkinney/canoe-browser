/*
 * "Connect" virtual radio for the VM pages: band-tagged frames { id, band, payload }.
 * Format and router contract: web/vm/BAND-FRAME.md.
 *
 *  - off (default on every load)
 *  - "same browser": BroadcastChannel 'harmony-band-frames', JSON text
 *      { "id": string, "band": string, "payload": base64 }   (same as the Harmony mobile pages' radio.js)
 *  - "WebSocket": the Track B band router (nixnode/node/lweb_bandrouter.py, default ws://127.0.0.1:8915/):
 *      JSON hello {hello:1, node, kind:"vm", bands:[band]} first, JSON {tune:[band]} on band change,
 *      then binary LWB1 DATA frames (26-byte header + band + payload, see lweb_bandframe.py).
 *      id <-> node_id (8 bytes hex) + seq (u32 hex); band <-> band; payload <-> payload.
 * URL rules: ws:// or wss:// only; no user:pass@, no ?query, no #fragment, no path other than "/" (the router
 * refuses paths too), never 0.0.0.0. Nothing about the connection is written to the page link.
 * Adapted from hark-lweb-mobile web/mobile/src/radio.js (BroadcastChannel side unchanged).
 */
(function (root) {
  'use strict';
  const CHANNEL = 'harmony-band-frames';
  const BANDS = ['915MHz', '868MHz', '433MHz', '2.4GHz'];
  const BAND_RE = /^[A-Za-z0-9.:_-]{1,16}$/;       // lweb_bandframe._BAND_RE
  const MAX_PAYLOAD = 255;                          // lweb_bandframe.MAX_DATA (one LoRa PHY payload)
  const HDR = 26, T_DATA = 0x01, MAGIC = [0x4C, 0x57, 0x42, 0x31]; // 'LWB1'
  const hex = (u) => Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
  function b64(bytes) { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
  function unb64(s) { if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) throw new Error('payload is not base64'); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
  function checkBand(b) { if (typeof b !== 'string' || !BAND_RE.test(b)) throw new Error('band must be 1-16 of A-Z a-z 0-9 . : _ -'); return b; }
  function parseFrame(data) {
    const f = typeof data === 'string' ? JSON.parse(data) : data;
    if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !f.id || f.id.length > 64 || typeof f.band !== 'string' || !f.band || f.band.length > 32) throw new Error('not a band frame');
    const bytes = unb64(f.payload); if (bytes.length > 4096) throw new Error('payload too large');
    return { id: f.id, band: f.band, bytes };
  }
  // ---- LWB1 binary (WebSocket to the band router)
  function packLWB1(band, nodeId, seq, payload) {
    const bb = new TextEncoder().encode(band), out = new Uint8Array(HDR + bb.length + payload.length), dv = new DataView(out.buffer);
    out.set(MAGIC, 0); out[4] = T_DATA; out[5] = 0; out[6] = 0; out[7] = bb.length; out.set(nodeId, 8);
    dv.setUint32(16, seq >>> 0); dv.setUint32(20, 0); dv.setUint16(24, payload.length);
    out.set(bb, HDR); out.set(payload, HDR + bb.length); return out;
  }
  function unpackLWB1(buf) {
    const m = new Uint8Array(buf); if (m.length < HDR) throw new Error('truncated');
    for (let i = 0; i < 4; i++) if (m[i] !== MAGIC[i]) throw new Error('bad magic');
    const dv = new DataView(m.buffer, m.byteOffset, m.length), blen = m[7], n = dv.getUint16(24);
    if (blen < 1 || blen > 16 || m.length !== HDR + blen + n) throw new Error('bad length');
    const band = new TextDecoder('ascii').decode(m.subarray(HDR, HDR + blen)); checkBand(band);
    return { type: m[4], flags: m[5], src: m[6], band, node: hex(m.subarray(8, 16)), seq: dv.getUint32(16), loopTag: dv.getUint32(20), bytes: m.slice(HDR + blen) };
  }
  function checkWsUrl(u) {
    let url; try { url = new URL(u); } catch (e) { throw new Error('not a URL'); }
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') throw new Error('use ws:// or wss://');
    if (url.username || url.password) throw new Error('no user:pass in the URL');
    if (url.search || url.hash || /[?#]/.test(u)) throw new Error('no ?query or #fragment (no tokens in URLs)');
    if (url.pathname !== '/') throw new Error('no path (the router only accepts "/")');
    if (url.hostname === '0.0.0.0' || url.hostname === '[::]') throw new Error('0.0.0.0 is not a peer address; use 127.0.0.1');
    return url.href;
  }
  class BandRadio {
    constructor(opt) {
      this.band = (opt && opt.band) || '915MHz'; this.onFrame = (opt && opt.onFrame) || (() => {});
      this.onStatus = (opt && opt.onStatus) || (() => {});
      this.mode = 'off'; this.bc = null; this.ws = null; this.wsReady = false; this.seen = new Set(); this.seenQ = [];
      this.node = crypto.getRandomValues(new Uint8Array(8)); this.nodeHex = hex(this.node);
      this.seq = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
      this.stats = { tx: 0, rx: 0, otherBand: 0, dup: 0, bad: 0, drop: 0 }; this.status = 'off'; this.lastDrop = '';
    }
    _seen(id) { if (this.seen.has(id)) return true; this.seen.add(id); this.seenQ.push(id); if (this.seenQ.length > 512) this.seen.delete(this.seenQ.shift()); return false; }
    _set(status) { this.status = status; this.onStatus(status, this); }
    _deliver(f) {
      if (this._seen(f.id)) { this.stats.dup++; return; }
      if (f.band !== this.band) { this.stats.otherBand++; this._set(this.status); return; }
      this.stats.rx++; this._set(this.status); this.onFrame(f.bytes, f);
    }
    _inBC(data) { let f; try { f = parseFrame(data); } catch (e) { this.stats.bad++; this._set(this.status); return; } this._deliver(f); }
    _inWS(data) {
      if (typeof data === 'string') {           // router control: hello reply, tune reply, drop notice
        let m; try { m = JSON.parse(data); } catch (e) { this.stats.bad++; return; }
        if (m && m.ok && m.router) { this.wsReady = true; this._set(`router ${m.router.slice(0, 8)}… · tuned ${(m.bands || []).join(',')}`); }
        else if (m && m.ok && m.bands) this._set(`router · tuned ${m.bands.join(',')}`);
        else if (m && m.drop) { this.stats.drop++; this.lastDrop = m.drop; this._set(`router dropped a frame: ${m.drop}`); }
        return;
      }
      let f; try { f = unpackLWB1(data); } catch (e) { this.stats.bad++; this._set(this.status); return; }
      if (f.type !== T_DATA) return;             // seal/open replies are not radio traffic
      this._deliver({ id: f.node + f.seq.toString(16).padStart(8, '0'), band: f.band, bytes: f.bytes, src: f.src, loopTag: f.loopTag });
    }
    connect(mode, wsUrl) {
      this.disconnect();
      if (mode === 'bc') {
        if (!('BroadcastChannel' in root)) { this._set('BroadcastChannel unsupported'); return false; }
        this.bc = new BroadcastChannel(CHANNEL); this.bc.onmessage = (e) => this._inBC(e.data); this.mode = 'bc'; this._set('same browser · listening'); return true;
      }
      if (mode === 'ws') {
        let href; try { href = checkWsUrl(wsUrl); checkBand(this.band); } catch (e) { this._set('refused: ' + e.message); return false; }
        this.mode = 'ws'; this._set('connecting ' + href);
        let ws; try { ws = new WebSocket(href); } catch (e) { this.mode = 'off'; this._set('WebSocket: ' + e.message); return false; }
        ws.binaryType = 'arraybuffer'; this.ws = ws;
        ws.onopen = () => { if (this.ws === ws) { ws.send(JSON.stringify({ hello: 1, node: this.nodeHex, kind: 'vm', bands: [this.band] })); this._set('WebSocket open · hello sent'); } };
        ws.onmessage = (e) => { if (this.ws === ws) this._inWS(e.data); };
        ws.onerror = () => { if (this.ws === ws) this._set('WebSocket error (is a band router listening at ' + href + '?)'); };
        ws.onclose = (e) => { if (this.ws === ws) { this.ws = null; this.wsReady = false; this.mode = 'off'; this._set('WebSocket closed' + (e.reason ? ': ' + e.reason : '')); } };
        return true;
      }
      this._set('off'); return true;
    }
    setBandValue(b) {
      checkBand(b); this.band = b;
      if (this.mode === 'ws' && this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ tune: [b] }));
    }
    disconnect() {
      if (this.bc) { this.bc.close(); this.bc = null; }
      if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch (e) { /* closed */ } }
      this.wsReady = false; this.mode = 'off'; this.status = 'off';
    }
    get live() { return (this.mode === 'bc' && !!this.bc) || (this.mode === 'ws' && !!this.ws && this.ws.readyState === 1 && this.wsReady); }
    send(bytes) {
      if (!this.live) return false;
      if (bytes.length > MAX_PAYLOAD) { this._set(`not sent: payload ${bytes.length} B > ${MAX_PAYLOAD} B`); return false; }
      this.seq = (this.seq + 1) >>> 0;
      const f = { id: this.nodeHex + this.seq.toString(16).padStart(8, '0'), band: this.band, payload: b64(bytes) };
      this._seen(f.id);
      if (this.mode === 'bc') this.bc.postMessage(JSON.stringify(f)); else this.ws.send(packLWB1(this.band, this.node, this.seq, bytes));
      this.stats.tx++; this._set(this.status); return f;
    }
  }
  // Builds the "Connect" card UI into `host`. Returns the radio. Starts off on every load.
  function mountRadio(host, opt) {
    const o = Object.assign({ band: '915MHz', port: 8915, onFrame: () => {} }, opt || {});
    const id = (s) => 'radio-' + s;
    host.innerHTML = '';
    const h = document.createElement('div');
    h.innerHTML = `
      <div class="row" role="radiogroup" aria-label="connect mode">
        <label class="pill"><input type="radio" name="${id('mode')}" value="off" checked> Off</label>
        <label class="pill"><input type="radio" name="${id('mode')}" value="bc"> Same browser</label>
        <label class="pill"><input type="radio" name="${id('mode')}" value="ws"> WebSocket</label>
      </div>
      <div class="row" style="margin-top:6px">
        <div class="grow"><label for="${id('band')}">Band</label><input id="${id('band')}" list="${id('bands')}" class="mono" maxlength="16" autocomplete="off"></div>
        <div class="grow" style="flex-basis:220px"><label for="${id('url')}">WebSocket URL (band router)</label><input id="${id('url')}" class="mono" autocomplete="off" spellcheck="false"></div>
      </div>
      <datalist id="${id('bands')}">${BANDS.map((b) => `<option value="${b}">`).join('')}</datalist>
      <div class="small mono" id="${id('status')}" style="margin-top:6px">off</div>`;
    host.append(h);
    const $ = (s) => document.getElementById(id(s));
    const radio = new BandRadio({ band: o.band, onFrame: o.onFrame });
    $('band').value = o.band; $('url').value = `ws://127.0.0.1:${o.port}`;
    radio.onStatus = (st, r) => { $('status').textContent = `${st} · node ${r.nodeHex} · tx ${r.stats.tx} · rx ${r.stats.rx} · other band ${r.stats.otherBand} · dup ${r.stats.dup} · bad ${r.stats.bad}${r.stats.drop ? ' · router drops ' + r.stats.drop : ''}`; };
    const apply = () => { const m = h.querySelector(`input[name="${id('mode')}"]:checked`).value; if (m === 'off') { radio.disconnect(); radio.onStatus('off', radio); } else radio.connect(m, $('url').value.trim()); };
    h.querySelectorAll(`input[name="${id('mode')}"]`).forEach((r) => r.addEventListener('change', apply));
    $('band').addEventListener('change', () => { const b = $('band').value.trim(); try { radio.setBandValue(b); radio.onStatus(radio.status, radio); } catch (e) { $('band').value = radio.band; radio.onStatus('band refused: ' + e.message, radio); } });
    $('url').addEventListener('change', () => { if (radio.mode === 'ws') apply(); });
    return radio;
  }
  const api = { BandRadio, mountRadio, parseFrame, packLWB1, unpackLWB1, checkWsUrl, checkBand, CHANNEL, BANDS, MAX_PAYLOAD, b64, unb64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HarmonyRadio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
