// Meshtastic band: which frequency YOUR radio is listening on, computed the way the firmware does.
// Read-only. Inputs come from the want_config stream the listener already receives (FromRadio
// `config` (5) -> Config.lora (6) and `channel` (10) -> primary Channel name). Nothing is ever
// written to the radio and nothing is transmitted.
//
// Sources (pinned):
//  * meshtastic/firmware develop @ 6aba010c7161665a29feee7885039b6c1ae01e06 (2026-12-21):
//    src/mesh/RadioInterface.cpp - regions[] (RDEF), RegionProfile spacing/padding, frequencySlotCount(),
//    resolveFrequencySlot(), applyModemConfig() frequency; src/mesh/MeshRadio.h modemPresetToParams(),
//    bwCodeToKHz(); src/DisplayFormatters.cpp getModemPresetDisplayName(); src/mesh/Channels.cpp getName()
//    (blank primary name -> preset display name, "Custom" when use_preset is false).
//  * meshtastic/protobufs master @ 5aea52024471beafe234564f123bc6dc961d0cd9: config.proto LoRaConfig field
//    numbers and RegionCode / ModemPreset enums; mesh.proto FromRadio.config = 5, channel = 10; channel.proto
//    Channel{index 1, settings 2, role 3}, ChannelSettings.name = 3, Role PRIMARY = 1.
//  Older 2.x firmware (master @ 6d41e279) uses floor() for the slot count and has no spacing/padding;
//  for every region with spacing = padding = 0 (US included) both give the same slots (tested).

/* RegionCode -> [name, freqStart MHz, freqEnd MHz, wideLora, profile, overrideSlot]  (develop regions[]) */
const P = { STD: [0, 0], EU868: [0, 0], UNDEF: [0, 0], LITE: [0.4, 0.0375], NARROW: [0, 0.0104], HAM20: [0, 0.0022], HAM100: [0, 0.01875] };
export const REGIONS = Object.freeze({
  0: ["UNSET", 902.0, 928.0, false, "UNDEF", 0], 1: ["US", 902.0, 928.0, false, "STD", 0], 2: ["EU_433", 433.0, 434.0, false, "STD", 0],
  3: ["EU_868", 869.4, 869.65, false, "EU868", 0], 4: ["CN", 470.0, 510.0, false, "STD", 0], 5: ["JP", 920.5, 923.5, false, "STD", 0],
  6: ["ANZ", 915.0, 928.0, false, "STD", 0], 7: ["KR", 920.0, 923.0, false, "STD", 0], 8: ["TW", 920.0, 925.0, false, "STD", 0],
  9: ["RU", 868.7, 869.2, false, "STD", 0], 10: ["IN", 865.0, 867.0, false, "STD", 0], 11: ["NZ_865", 864.0, 868.0, false, "STD", 0],
  12: ["TH", 920.0, 925.0, false, "STD", 0], 13: ["LORA_24", 2400.0, 2483.5, true, "STD", 0], 14: ["UA_433", 433.0, 434.7, false, "STD", 0],
  16: ["MY_433", 433.0, 435.0, false, "STD", 0], 17: ["MY_919", 919.0, 924.0, false, "STD", 0], 18: ["SG_923", 917.0, 925.0, false, "STD", 0],
  19: ["PH_433", 433.0, 434.7, false, "STD", 0], 20: ["PH_868", 868.0, 869.4, false, "STD", 0], 21: ["PH_915", 915.0, 918.0, false, "STD", 0],
  22: ["ANZ_433", 433.05, 434.79, false, "STD", 0], 23: ["KZ_433", 433.075, 434.775, false, "STD", 0], 24: ["KZ_863", 863.0, 868.0, false, "STD", 0],
  25: ["NP_865", 865.0, 868.0, false, "STD", 0], 26: ["BR_902", 902.0, 907.5, false, "STD", 0],
  27: ["ITU1_2M", 144.0, 146.0, false, "HAM20", 26], 28: ["ITU2_2M", 144.0, 148.0, false, "HAM20", 51], 29: ["EU_866", 865.6, 867.6, false, "LITE", 0],
  32: ["EU_N_868", 869.4, 869.65, false, "NARROW", 1], 33: ["ITU3_2M", 144.0, 148.0, false, "HAM20", 33], 34: ["ITU1_70CM", 430.0, 440.0, false, "HAM100", 37],
  35: ["ITU2_70CM", 420.0, 450.0, false, "HAM100", 137], 36: ["ITU3_70CM", 430.0, 450.0, false, "HAM100", 37], 37: ["ITU2_125CM", 220.0, 225.0, false, "HAM100", 37],
});
/* ModemPreset -> [enum name, display name, bw kHz, bw kHz wide, sf, cr]  (develop modemPresetToParams + DisplayFormatters) */
export const PRESETS = Object.freeze({
  0: ["LONG_FAST", "LongFast", 250, 812.5, 11, 5], 1: ["LONG_SLOW", "LongSlow", 125, 406.25, 12, 8], 2: ["VERY_LONG_SLOW", "Invalid", 250, 812.5, 11, 5],
  3: ["MEDIUM_SLOW", "MediumSlow", 250, 812.5, 10, 5], 4: ["MEDIUM_FAST", "MediumFast", 250, 812.5, 9, 5], 5: ["SHORT_SLOW", "ShortSlow", 250, 812.5, 8, 5],
  6: ["SHORT_FAST", "ShortFast", 250, 812.5, 7, 5], 7: ["LONG_MODERATE", "LongMod", 125, 406.25, 11, 8], 8: ["SHORT_TURBO", "ShortTurbo", 500, 1625, 7, 5],
  9: ["LONG_TURBO", "LongTurbo", 500, 1625, 11, 8], 10: ["LITE_FAST", "LiteFast", 125, 125, 9, 5], 11: ["LITE_SLOW", "LiteSlow", 125, 125, 10, 5],
  12: ["NARROW_FAST", "NarrowFast", 62.5, 62.5, 7, 6], 13: ["NARROW_SLOW", "NarrowSlow", 62.5, 62.5, 8, 6], 14: ["TINY_FAST", "TinyFast", 15.6, 15.6, 7, 5],
  15: ["TINY_SLOW", "TinySlow", 15.6, 15.6, 8, 6], 16: ["MEDIUM_TURBO", "MediumTurbo", 500, 1625, 9, 5],
});
export const PRESET_BY_DISPLAY = Object.freeze(Object.fromEntries(Object.entries(PRESETS).filter(([, p]) => p[1] !== "Invalid").map(([k, p]) => [p[1], +k])));
/** meshClient carrier id for the US 902-928 MHz ISM band (L-Web meshClient carrier table). */
export const CARRIER_ISM_US915 = Object.freeze({ id: 0x1e, name: "ISM_US915_LORA", lo: 902.0, hi: 928.0 });

/** djb2 exactly as the firmware's hash(): uint32 arithmetic over the UTF-8 bytes. */
export function djb2(s) { let h = 5381; for (const c of new TextEncoder().encode(s)) h = (Math.imul(h, 33) + c) >>> 0; return h >>> 0; }

const bwCodeToKHz = c => c === 31 ? 31.25 : c === 62 ? 62.5 : c === 200 ? 203.125 : c === 400 ? 406.25 : c === 800 ? 812.5 : c === 1600 ? 1625 : c;
const presetParams = (preset, wide) => { const p = PRESETS[preset] || PRESETS[0]; return { bw: wide ? p[3] : p[2], sf: p[4], cr: p[5] }; };
export const presetDisplay = (preset, usePreset = true) => !usePreset ? "Custom" : (PRESETS[preset]?.[1] ?? "Invalid");

/** Firmware frequency for a LoRaConfig (+ primary channel name). Returns the band the radio is on. */
export function computeBand(lora, channelName = "") {
  const regionCode = lora.region ?? 0, R = REGIONS[regionCode] || REGIONS[0], [region, f0, f1, wide, prof, overrideSlot] = R, [spacing, padding] = P[prof];
  const usePreset = !!lora.usePreset, preset = lora.modemPreset ?? 0;
  let { bw, sf, cr } = presetParams(preset, wide);
  if (usePreset) { if (lora.codingRate >= 5 && lora.codingRate <= 8) cr = lora.codingRate; }
  else { sf = lora.spreadFactor || 11; cr = lora.codingRate || 5; bw = bwCodeToKHz(lora.bandwidth || 0) || 250; }
  const notes = [];
  if (!usePreset && f1 - f0 < spacing + 2 * padding + bw / 1000) { bw = presetParams(0, wide).bw; notes.push("custom bandwidth wider than the region: firmware falls back"); }
  const slotWidth = spacing + 2 * padding + bw / 1000;
  const numSlots = regionCode === 0 ? 0 : Math.round((f1 - f0 + spacing) / slotWidth);
  const displayName = presetDisplay(preset, usePreset), name = channelName || displayName;
  let slot, slotFrom;
  if (lora.channelNum > 0 && lora.channelNum <= numSlots) { slot = lora.channelNum; slotFrom = "channel_num"; }
  else if (overrideSlot > 0 && overrideSlot <= numSlots) { slot = overrideSlot; slotFrom = "region override"; }
  else if (!numSlots) { slot = 1; slotFrom = "unset region"; }
  else { slot = (djb2(overrideSlot === -1 ? displayName : name) % numSlots) + 1; slotFrom = `hash of "${overrideSlot === -1 ? displayName : name}"`; }
  if (lora.channelNum > numSlots) notes.push(`channel_num ${lora.channelNum} is above ${numSlots}: firmware resets it`);
  let mhz = f0 + bw / 2000 + padding + (slot - 1) * slotWidth;
  const override = lora.overrideFrequency ? +lora.overrideFrequency : 0;
  if (override) { mhz = override; slotFrom = "override_frequency"; }
  const offset = +lora.frequencyOffset || 0; mhz += offset;
  mhz = Math.round(mhz * 1e6) / 1e6;
  const presetName = usePreset ? (PRESETS[preset]?.[0] ?? "LONG_FAST") : "CUSTOM";
  const carrier = mhz >= CARRIER_ISM_US915.lo && mhz <= CARRIER_ISM_US915.hi && (region === "US" || region === "UNSET") ? { id: CARRIER_ISM_US915.id, name: CARRIER_ISM_US915.name } : null;
  return { region, regionCode, preset: presetName, presetDisplay: displayName, usePreset, channelName: channelName || null, hashedName: name,
    numSlots, slot: override ? null : slot, slotFrom, mhz, bwKHz: bw, sf, cr, offsetMHz: offset, overrideMHz: override || null, carrier, notes };
}

export const fmtMHz = x => x.toFixed(3) + " MHz";
export function bandLabel(b) {
  if (!b) return "";
  return [b.region, b.preset, b.slot ? "slot " + b.slot : "override", fmtMHz(b.mhz), "BW " + (b.bwKHz % 1 ? b.bwKHz : b.bwKHz.toFixed(0)) + " kHz", "SF" + b.sf, "CR 4/" + b.cr].join(" · ");
}
/** Compact tag stored on every heard packet / observed edge. */
export const bandTag = b => b && { region: b.region, preset: b.preset, mhz: b.mhz, slot: b.slot, bwKHz: b.bwKHz, sf: b.sf, carrier_id: b.carrier?.id ?? null, carrier: b.carrier?.name ?? null };
export const bandKey = t => t ? `${t.region}/${t.preset}/${t.mhz.toFixed(3)}` : null;

/* ---------- want_config stream (FromRadio protobufs) ---------- */
function* fields(b) {
  let i = 0;
  const rv = () => { let r = 0, m = 1, x; do { x = b[i++]; if (x === undefined) throw Error("truncated"); r += (x & 127) * m; m *= 128; } while (x & 128); return r; };
  while (i < b.length) {
    const k = rv(), f = Math.floor(k / 8), w = k & 7;
    if (w === 0) yield [f, w, rv()];
    else if (w === 2) { const n = rv(); if (i + n > b.length) throw Error("truncated"); yield [f, w, b.subarray(i, i + n)]; i += n; }
    else if (w === 5) { if (i + 4 > b.length) throw Error("truncated"); yield [f, w, b.subarray(i, i + 4)]; i += 4; }
    else if (w === 1) { if (i + 8 > b.length) throw Error("truncated"); i += 8; }
    else throw Error("wire type " + w);
  }
}
const f32 = v => new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);
const i32 = v => v > 0x7fffffff ? v - 0x100000000 : v;   // only for small values (tx_power); 10-byte negatives exceed 2^53 but tx_power is never read here

/** Config.LoRaConfig (config.proto field numbers). */
export function decodeLoRaConfig(b) {
  const c = { usePreset: false, modemPreset: 0, bandwidth: 0, spreadFactor: 0, codingRate: 0, frequencyOffset: 0, region: 0, hopLimit: 0, txEnabled: false, channelNum: 0, overrideFrequency: 0 };
  for (const [f, w, v] of fields(b)) {
    if (f === 1 && w === 0) c.usePreset = !!v; else if (f === 2 && w === 0) c.modemPreset = v; else if (f === 3 && w === 0) c.bandwidth = v;
    else if (f === 4 && w === 0) c.spreadFactor = v; else if (f === 5 && w === 0) c.codingRate = v; else if (f === 6 && w === 5) c.frequencyOffset = f32(v);
    else if (f === 7 && w === 0) c.region = v; else if (f === 8 && w === 0) c.hopLimit = v; else if (f === 9 && w === 0) c.txEnabled = !!v;
    else if (f === 11 && w === 0) c.channelNum = v; else if (f === 14 && w === 5) c.overrideFrequency = f32(v);
  }
  return c;
}
/** One FromRadio -> {lora} | {channel: {index, role, name}} | null. */
export function decodeConfigFrame(b) {
  for (const [f, w, v] of fields(b)) {
    if (f === 5 && w === 2) { for (const [g, w2, x] of fields(v)) if (g === 6 && w2 === 2) return { lora: decodeLoRaConfig(x) }; return null; }
    if (f === 10 && w === 2) { const ch = { index: 0, role: 0, name: "" };
      for (const [g, w2, x] of fields(v)) { if (g === 1 && w2 === 0) ch.index = i32(x); else if (g === 3 && w2 === 0) ch.role = x;
        else if (g === 2 && w2 === 2) for (const [h, w3, y] of fields(x)) if (h === 3 && w3 === 2) ch.name = new TextDecoder().decode(y); }
      return { channel: ch }; }
    if (f === 7 && w === 0) return { configComplete: v };
  }
  return null;
}

/** Collects LoRaConfig + primary channel from the want_config stream; emits the band when known. */
export class BandWatcher {
  constructor(onband = () => {}) { this.lora = null; this.primary = null; this.band = null; this.onband = onband; }
  push(b) {
    let d; try { d = decodeConfigFrame(b); } catch { return null; }
    if (!d) return null;
    if (d.lora) this.lora = d.lora;
    if (d.channel && d.channel.role === 1) this.primary = d.channel;
    if (this.lora && (d.lora || d.channel?.role === 1 || d.configComplete)) {
      const nb = computeBand(this.lora, this.primary?.name || "");
      if (!this.band || bandLabel(nb) !== bandLabel(this.band) || nb.channelName !== this.band.channelName) { this.band = nb; this.onband(nb); }
    }
    return d;
  }
}

/** Compare your band with the presets live SoCal traffic uses (meshview channel names, e.g. LongTurbo).
 *  Each live channel name that is a preset display name is assumed to be on that preset's default slot
 *  (hash of the name) in your region. Returns {match, onLive, live:[{name, paths, mhz, slot}], text}. */
export function compareWithLive(band, channelCounts) {
  if (!band) return null;
  const live = Object.entries(channelCounts || {}).sort((a, b) => b[1] - a[1]).map(([name, n]) => {
    const p = PRESET_BY_DISPLAY[name];
    const b = p == null ? null : computeBand({ region: band.regionCode, usePreset: true, modemPreset: p }, name);
    return { name, paths: n, preset: p == null ? null : PRESETS[p][0], mhz: b?.mhz ?? null, slot: b?.slot ?? null };
  });
  const same = live.find(l => l.preset === band.preset && l.mhz != null && Math.abs(l.mhz - band.mhz) < 0.0005);
  const list = live.map(l => `${l.name}${l.mhz != null ? ` (${fmtMHz(l.mhz)}, slot ${l.slot})` : ""} · ${l.paths} path${l.paths === 1 ? "" : "s"}`).join("; ");
  if (same) return { match: true, onLive: same.name, live, text: `Your radio is on ${same.name} at ${fmtMHz(band.mhz)}, one of the presets live SoCal traffic uses (${list}).` };
  return { match: false, onLive: null, live, text: `Your radio is on ${band.presetDisplay} at ${fmtMHz(band.mhz)}${band.slot ? ` (slot ${band.slot})` : ""}, which is not where the live SoCal traffic is. In the last 24 h meshview heard traceroutes on: ${list}. Your radio only hears packets on its own preset and frequency.` };
}
