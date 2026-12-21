// Attach delivery-path records to everything a radio adapter sends or relays (PATH-RECORD.md).
// Wraps the vendored MeshCoreAdapter / MeshtasticAdapter without changing them:
//   send(frames)            -> origin record [this Canoe, t=0] rides with each batch
//   relay(frames, record)   -> this Canoe appends itself (budgeted to the carrier MTU)
//   onpath(frames, record)  <- every received batch: carried record + carrier-exposed hops + us
// Pacing (one packet every few seconds) is the adapter's own. Nothing here sends on its own.
import { makeCodex } from "./codex.js";
import { withPathProfile, packBatch, unpackBatch, appendHop, hop, makeRecord, budgetFor, recordSize as PR_size } from "./path-record.js";
import { encodeToRadioPacket } from "./meshtastic.js";
import { sendChannelData } from "./meshcore.js";
import { decodeFromRadioFull, recordFromMeshtastic, parseChannelDataRecv, mergeCarried, PRIVATE_APP } from "./path-ingest.js";

export function attachPathRecords(adapter, { codexTable, self, carrier = adapter.name, now = () => Date.now(), onpath = () => {} }) {
  const codex = makeCodex(withPathProfile(codexTable)), q = [];
  const wire = batch => carrier === "meshcore" ? sendChannelData(adapter.channel, batch)
    : encodeToRadioPacket({ payload: batch, channel: adapter.channel, hopLimit: adapter.hopLimit, id: crypto.getRandomValues(new Uint32Array(1))[0] });
  async function flush() {
    adapter.timer = null;
    while (q.length) {
      const job = q[0], p = packBatch(codex, job.frames, job.record, carrier);
      if (p.rest.length) job.frames = p.rest; else q.shift();
      await adapter._pace(); await adapter.write(wire(p.batch));
    }
  }
  const enqueue = (frames, record) => { if (!adapter.up || !frames.length) return; q.push({ frames: [...frames], record }); if (!adapter.timer) adapter.timer = setTimeout(flush, 150); };
  adapter.send = frames => { const t = now(); enqueue(frames, makeRecord({ t0: Math.floor(t / 1000), hops: [{ carrier: "canoe", id: self, tMs: t % 1000 }] })); };
  // A relay appends itself unless the record already ends with this Canoe's own receive hop.
  adapter.relay = (frames, record) => { const t = now(), last = record.hops.at(-1), mine = last && last.carrier === "canoe" && last.id.length === self.length && last.id.every((b, i) => b === self[i]);
    const h = hop({ carrier: "canoe", id: self, tMs: record.t0 != null ? t - record.t0 * 1000 : null });
    let r = mine ? record : appendHop(record, h, { budget: budgetFor(carrier, 1) });
    while (PR_size(r) > budgetFor(carrier, 1)) r = appendHop({ ...r, hops: r.hops.slice(0, -1) }, r.hops.at(-1), { budget: budgetFor(carrier, 1) });
    enqueue(frames, r); };
  // receive side: keep the adapter's frame delivery, add the path
  if (carrier === "meshtastic") {
    adapter._fromRadio = pb => {
      let p; try { p = decodeFromRadioFull(pb).packet; } catch { return; }
      if (!p || !p.decoded || p.decoded.portnum !== PRIVATE_APP) return;
      const u = unpackBatch(codex, p.decoded.payload), t = now(), base = recordFromMeshtastic(p, { self, now: t }).record;
      for (const f of u.frames) adapter.onframe(f, adapter.name, { from: p.from });
      const me = base.hops.at(-1), rec = u.record ? mergeCarried(u.record, base.hops.slice(1, -1), hop({ carrier: "canoe", id: self, tMs: u.record.t0 != null ? t - u.record.t0 * 1000 : null, snr: me.snr, rssi: me.rssi })) : base;
      onpath(u.frames, rec);
    };
  } else if (carrier === "meshcore") {
    const prev = adapter._frame.bind(adapter);
    adapter._frame = f => {
      const m = parseChannelDataRecv(f);
      if (!m || m.channel !== adapter.channel) return prev(f);
      adapter.write?.(Uint8Array.of(0x0a));                             // SYNC_NEXT: keep draining, as the adapter does
      const u = unpackBatch(codex, m.payload), t = now();
      for (const fr of u.frames) adapter.onframe(fr, adapter.name, { snr: m.snr });
      const legs = m.hops ? [hop({ carrier: "gap", id: [m.hops] })] : [], me = hop({ carrier: "canoe", id: self, tMs: u.record?.t0 != null ? t - u.record.t0 * 1000 : null, snr: m.snr });
      onpath(u.frames, u.record ? mergeCarried(u.record, legs, me) : makeRecord({ t0: Math.floor(t / 1000), hops: [...legs, me] }));
    };
  }
  return adapter;
}
