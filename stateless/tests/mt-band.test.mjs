// Meshtastic band from the want_config stream, firmware frequency formula (read-only).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeBand, bandLabel, bandTag, djb2, decodeConfigFrame, BandWatcher, compareWithLive, PRESETS, REGIONS, CARRIER_ISM_US915 } from "../radio/mt-band.js";
import { PathListener } from "../radio/path-listen.js";
const V = JSON.parse(readFileSync(new URL("../radio/band_vectors.json", import.meta.url), "utf8"));
const bytes = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
const PRESET_NUM = Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [p[0], +k]));

test("known SoCal frequencies: US LongFast default slot 20 = 906.875 MHz, LongTurbo slot 14 = 908.750 MHz", () => {
  const lf = computeBand({region: 1, usePreset: true, modemPreset: 0});
  assert.deepEqual([lf.numSlots, lf.slot, lf.mhz, lf.bwKHz, lf.sf, lf.cr], [104, 20, 906.875, 250, 11, 5]);
  const lt = computeBand({region: 1, usePreset: true, modemPreset: 9});
  assert.deepEqual([lt.numSlots, lt.slot, lt.mhz, lt.bwKHz, lt.sf, lt.cr], [52, 14, 908.75, 500, 11, 8]);
  assert.equal(bandLabel(lt), "US · LONG_TURBO · slot 14 · 908.750 MHz · BW 500 kHz · SF11 · CR 4/8");
  assert.equal(computeBand({region: 1, usePreset: true, modemPreset: 9, channelNum: 14}).mhz, 908.75);
});
test("US default slot -> frequency vectors (independent Python implementation of the firmware formula)", () => {
  for (const [k, e] of Object.entries(V.us_defaults)) {
    const m = /^(\w+?)(?:_slot_(\d+))?$/.exec(k), b = computeBand({region: 1, usePreset: true, modemPreset: PRESET_NUM[m[1]], channelNum: m[2] ? +m[2] : 0});
    assert.deepEqual([b.numSlots, b.slot, b.mhz], [e.slots, e.slot, e.mhz], k);
  }
});
test("older 2.x floor() slot count equals develop round() for every US preset (PRESETS_STD; spacing = padding = 0)", () => {
  for (const k of [0, 1, 3, 4, 5, 6, 7, 8, 9, 16]) { const bw = PRESETS[k][2] / 1000; assert.equal(Math.floor(26 / bw), Math.round(26 / bw), PRESETS[k][0]); }
});
test("djb2 matches the firmware hash", () => {
  assert.equal(djb2(""), 5381); assert.equal(djb2("LongFast") % 104, 19); assert.equal(djb2("LongTurbo") % 52, 13);
});
test("override_frequency wins, frequency_offset is added, channel_num above range is ignored", () => {
  assert.equal(computeBand({region: 1, usePreset: true, modemPreset: 0, overrideFrequency: 915.125, frequencyOffset: 0.0125}).mhz, 915.1375);
  const b = computeBand({region: 1, usePreset: true, modemPreset: 9, channelNum: 99});
  assert.equal(b.slot, 14); assert.match(b.notes.join(), /above 52/);
});
test("custom (use_preset false) uses bandwidth/spread_factor/coding_rate and hashes \"Custom\"", () => {
  const b = computeBand({region: 1, usePreset: false, bandwidth: 125, spreadFactor: 10, codingRate: 6});
  assert.deepEqual([b.bwKHz, b.sf, b.cr, b.numSlots, b.slot], [125, 10, 6, 208, (djb2("Custom") % 208) + 1]);
});
test("non-US regions carry no ISM_US915 carrier id; EU_868 single slot", () => {
  const eu = computeBand({region: 3, usePreset: true, modemPreset: 0});
  assert.equal(eu.numSlots, 1); assert.equal(eu.mhz, 869.525); assert.equal(eu.carrier, null);
  assert.equal(REGIONS[1][0], "US"); assert.deepEqual(computeBand({region: 1, usePreset: true}).carrier, {id: 0x1e, name: "ISM_US915_LORA"}); assert.equal(CARRIER_ISM_US915.id, 30);
});
test("want_config fixture streams (official Meshtastic protobufs) -> band", () => {
  for (const [name, s] of Object.entries(V.streams)) {
    let got = null; const w = new BandWatcher(b => { got = b; });
    for (const h of s.stream) w.push(bytes(h));
    assert.ok(got, name); assert.deepEqual([got.numSlots, got.slot, got.mhz], [s.expect.slots, s.expect.slot, s.expect.mhz], name);
  }
  const d = decodeConfigFrame(bytes(V.streams.us_longturbo_default.stream[2]));
  assert.equal(d.lora.region, 1); assert.equal(d.lora.modemPreset, 9); assert.equal(d.lora.usePreset, true); assert.equal(d.lora.hopLimit, 3);
  let got = null; const w = new BandWatcher(b => { got = b; }); for (const h of V.streams.us_mediumfast_named.stream) w.push(bytes(h));
  assert.equal(got.channelName, "MediumFast"); assert.equal(got.mhz, 913.125);
});
test("listener: config frames set the band, are never treated as packets, and heard records are tagged", () => {
  const seen = []; let band = null;
  const L = new PathListener({codexTable: {version: 1, profiles: [{byte: 0, id: "pad", kind: "pad"}, {byte: 13, id: "rp13-v1", kind: "fixed", length: 13}]}, onrecord: r => seen.push(r), onband: b => { band = b; }});
  for (const h of V.streams.us_longturbo_default.stream) assert.equal(L.feed("meshtastic", bytes(h)), null);
  assert.equal(band.mhz, 908.75); assert.equal(seen.length, 0);
  const P = JSON.parse(readFileSync(new URL("../radio/path_vectors.json", import.meta.url), "utf8"));
  const any = Object.values(P.meshtastic.fromradio).find(h => typeof h === "string");
  L.feed("meshtastic", bytes(any));
  assert.ok(seen.length >= 1);
  for (const r of seen) assert.deepEqual(r.band, bandTag(band));
  assert.deepEqual(seen[0].band, {region: "US", preset: "LONG_TURBO", mhz: 908.75, slot: 14, bwKHz: 500, sf: 11, carrier_id: 0x1e, carrier: "ISM_US915_LORA"});
});
test("compare with live traffic: names the presets live SoCal traffic is on", () => {
  const counts = {LongFast: 83, LongTurbo: 66, MediumFast: 1};
  const lt = compareWithLive(computeBand({region: 1, usePreset: true, modemPreset: 9}), counts);
  assert.equal(lt.match, true); assert.equal(lt.onLive, "LongTurbo");
  const ss = compareWithLive(computeBand({region: 1, usePreset: true, modemPreset: 5}), counts);
  assert.equal(ss.match, false); assert.match(ss.text, /LongFast \(906\.875 MHz, slot 20\).*LongTurbo \(908\.750 MHz, slot 14\).*MediumFast \(913\.125 MHz, slot 45\)/);
  const off = compareWithLive(computeBand({region: 1, usePreset: true, modemPreset: 9, channelNum: 3}), counts);
  assert.equal(off.match, false);
});
test("read-only: mt-band never encodes or writes anything to the radio", () => {
  const src = readFileSync(new URL("../radio/mt-band.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\.write\(|encodeToRadio|set_config|setConfig|admin/i);
});
