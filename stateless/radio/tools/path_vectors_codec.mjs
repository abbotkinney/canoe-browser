// Codec half of radio/path_vectors.json: path records and carrier batches with their bytes.
// path_vectors_mt.py decodes every record again with an independent Python reader.
// Usage: node path_vectors_codec.mjs > /tmp/codec_path.json
import fs from "node:fs";
import * as PR from "../path-record.js";
import { makeCodex } from "../codex.js";
const table = PR.withPathProfile(JSON.parse(fs.readFileSync(new URL("../codex.json", import.meta.url))));
const codex = makeCodex(table), hx = b => Buffer.from(b).toString("hex");
const self = Uint8Array.from([0xca, 0x0e, 0x51, 0x7a]);
const T0 = 1798000000;
const recs = {
  empty: PR.makeRecord({}),
  origin_only: PR.makeRecord({ t0: T0, hops: [{ carrier: "canoe", id: self, tMs: 0 }] }),
  meshcore_3hop: PR.makeRecord({ t0: T0, hops: [{ carrier: "canoe", id: self, tMs: 0 }, { carrier: "meshcore", id: [0xda] }, { carrier: "meshcore", id: [0xec] },
    { carrier: "meshcore", id: [0xb6] }, { carrier: "canoe", id: [0x0b, 0xb0, 0xe5, 0x01], tMs: 2730, snr: -2.5, rssi: -93 }] }),
  meshtastic_gap: PR.makeRecord({ t0: T0, hops: [{ carrier: "meshtastic", id: 1028937881 }, PR.gapHop(2), { carrier: "meshtastic", id: [0x40] },
    { carrier: "canoe", id: self, tMs: 1460, snr: 6.25, rssi: -101 }] }),
  sound_hub: PR.makeRecord({ t0: T0, hops: [{ carrier: "canoe", id: self, tMs: 0 }, { carrier: "sound", id: [0x11, 0x22, 0x33, 0x44], tMs: 1530 },
    { carrier: "hub", id: [0x55, 0x66, 0x77, 0x88], tMs: 200000 }] }),
  truncated: PR.makeRecord({ t0: T0, dropped: 9, hops: [{ carrier: "canoe", id: self, tMs: 0 }, { carrier: "meshcore", id: [0x46, 0xf3], snr: 7 }] }),
  no_t0: PR.makeRecord({ hops: [{ carrier: "unknown", id: [1] }, { carrier: "meshcore", id: [2, 3, 4] }] }),
};
const out = { schema: "lweb.path-record/1", t_unit_ms: PR.T_UNIT_MS, records: {}, batches: {}, invalid: {} };
for (const [k, r] of Object.entries(recs)) out.records[k] = { hex: hx(PR.encode(r)), t0: r.t0, dropped: r.dropped,
  hops: r.hops.map(h => ({ carrier: h.carrier, id: hx(h.id), tMs: h.tMs, snr: h.snr, rssi: h.rssi })) };
const frames = Array.from({ length: 12 }, (_, i) => Uint8Array.from({ length: 13 }, (_, j) => (i * 13 + j) & 255));
for (const carrier of ["meshcore", "meshtastic"]) {
  const p = PR.packBatch(codex, frames, recs.meshcore_3hop, carrier);
  out.batches[carrier] = { mtu: PR.MTU[carrier], frames_in: frames.length, frames_sent: p.sent, batch: hx(p.batch), length: p.batch.length, record: out.records.meshcore_3hop.hex };
}
out.batches.frames = frames.map(hx);
out.invalid = { bad_version: "2100", truncated_hop: "1201ca0e", trailing: "1000ff", reserved_flags: "1400", bad_time: "1001a401ffffffffff7f" };
console.log(JSON.stringify(out));
