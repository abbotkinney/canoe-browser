import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as MT from "../radio/meshtastic.js";
import * as MC from "../radio/meshcore.js";
import { makeCodex } from "../radio/codex.js";

// Vectors come from the official libraries: Meshtastic's Python protobufs and meshcore.js.
const V = JSON.parse(fs.readFileSync(new URL("../radio/radio_vectors.json", import.meta.url)));
const table = JSON.parse(fs.readFileSync(new URL("../radio/codex.json", import.meta.url)));
const hex = u => Buffer.from(u).toString("hex"), bin = h => Uint8Array.from(Buffer.from(h, "hex"));
const M = V.meshtastic, C = V.meshcore;

test("Meshtastic: our ToRadio packet matches the official protobuf byte for byte", () => {
  assert.equal(hex(MT.encodeToRadioPacket({ payload: bin(M.payload), id: 0x12345678 })), M.toradio_basic);
  assert.equal(hex(MT.encodeToRadioPacket({ payload: bin(M.payload), id: 0xdeadbeef, channel: 2, hopLimit: 5 })), M.toradio_channel2_hop5);
  assert.equal(hex(MT.encodeWantConfig(0x9abcdef0)), M.want_config);
});

test("Meshtastic: we read private-port packets out of real FromRadio bytes and skip everything else", () => {
  const p = MT.decodeFromRadio(bin(M.fromradio_private)).packet;
  assert.deepEqual({ from: p.from, channel: p.channel, portnum: p.portnum, payload: hex(p.payload) }, { from: 0x0a0b0c0d, channel: 1, portnum: 256, payload: M.payload });
  assert.equal(MT.decodeFromRadio(bin(M.fromradio_config_complete)).packet, null);
  assert.equal(MT.decodeFromRadio(bin(M.fromradio_text)).packet.portnum, 1);
});

test("Meshtastic: USB framing round-trips and resyncs past debug text", () => {
  const pb = bin(M.toradio_basic), d = new MT.SerialDeframer();
  const stream = Uint8Array.from([...new TextEncoder().encode("INFO boot\r\n"), ...MT.frameSerial(pb), ...MT.frameSerial(pb)]);
  const got = [...d.push(stream.slice(0, 20)), ...d.push(stream.slice(20))];
  assert.deepEqual(got.map(hex), [M.toradio_basic, M.toradio_basic]);
});

test("MeshCore: our commands match meshcore.js byte for byte", async () => {
  assert.equal(hex(MC.appStart("test")), C.app_start_test);
  assert.equal(hex(MC.deviceQuery(3)), C.device_query_3);
  assert.equal(hex(MC.getChannel(2)), C.get_channel_2);
  assert.equal(hex(MC.syncNext()), C.sync_next);
  assert.equal(hex(MC.setChannel(3, "#lweb", bin(C.secret))), C.set_channel_3);
  assert.equal(hex(MC.sendChannelData(3, bin(C.payload))), C.send_channel_data);
  assert.equal(hex(MC.frameSerial(MC.deviceQuery(3))), C.serial_device_query);
});

test("MeshCore: we parse channel datagrams the way meshcore.js does", () => {
  const m = MC.parseChannelData(bin(C.channel_data_recv)), p = C.channel_data_recv_parsed;
  assert.deepEqual({ snr: m.snr, channel: m.channel, pathLen: m.pathLen, dataType: m.dataType, payload: hex(m.payload) }, p);
});

test("MeshCore: hashtag channel key matches the docs' #test example", async () => {
  assert.equal(hex(await MC.hashtagSecret("#test")), "9cd8fcf22a47333b591d96a2b848b73f");
});

test("MeshCore: datagrams never exceed the 165-byte radio limit", () => {
  assert.throws(() => MC.sendChannelData(1, new Uint8Array(166)));
});

test("a full fax rides each mesh in a few packets, and comes back as the same frames", () => {
  const codex = makeCodex(table), frames = Array.from({ length: 61 }, (_, i) => Uint8Array.from({ length: 13 }, (_, j) => (i * 13 + j) & 255));
  for (const [max, expect] of [[MT.MAX_PAYLOAD, 4], [MC.MAX_PAYLOAD, 6]]) {
    const per = Math.floor((max - 1) / 14), batches = [];
    for (let i = 0; i < frames.length; i += per) batches.push(codex.encode(frames.slice(i, i + per).map(f => ["rp13-v1", f])));
    assert.equal(batches.length, expect); assert.ok(batches.every(b => b.length <= max));
    assert.deepEqual(batches.flatMap(b => codex.decode(b).items.map(x => hex(x.payload))), frames.map(hex));
  }
});

test("adapters deliver RP-13 frames they hear to Air, and batch what they send", async () => {
  const frame = Uint8Array.from({ length: 13 }, (_, i) => i + 1), codex = makeCodex(table);
  const mt = new MT.MeshtasticAdapter({ codexTable: table }), heard = [];
  mt.onframe = (f, via) => heard.push([via, hex(f)]);
  const pkt = [];   // FromRadio{packet{decoded{portnum 256, payload batch}}} built with our own encoder
  const inner = MT.encodeToRadioPacket({ payload: codex.encode([["rp13-v1", frame]]), id: 1 });
  mt._fromRadio(Uint8Array.from([0x12, ...inner.slice(1)]));   // same MeshPacket bytes under FromRadio field 2
  const mc = new MC.MeshCoreAdapter({ codexTable: table }); mc.channel = 3; mc.write = async f => pkt.push(hex(f)); mc.up = true;
  mc.onframe = (f, via) => heard.push([via, hex(f)]);
  const batch = codex.encode([["rp13-v1", frame]]);
  mc._frame(Uint8Array.from([0x1b, 0, 0, 0, 3, 0, 0x4c, 0xff, batch.length, ...batch]));
  assert.deepEqual(heard, [["meshtastic", hex(frame)], ["meshcore", hex(frame)]]);
  mc.send([frame, frame]); await mc._flush();
  assert.equal(pkt.filter(p => p.startsWith("3e03ff4cff")).length, 1);   // two frames, one datagram
});

test("radios pace themselves: one packet every 4 seconds at most", async () => {
  const table = JSON.parse(fs.readFileSync(new URL("../radio/codex.json", import.meta.url)));
  const mc = new MC.MeshCoreAdapter({ codexTable: table }); mc.channel = 1; mc.up = true; mc.minGapMs = 50;
  const t = []; mc.write = async () => t.push(Date.now());
  mc.send(Array.from({ length: 23 }, () => new Uint8Array(13))); await mc._flush();
  assert.equal(t.length, 3); assert.ok(t[2] - t[1] >= 45 && t[1] - t[0] >= 45);
  assert.equal(new MT.MeshtasticAdapter({ codexTable: table }).minGapMs, 4000);
});
