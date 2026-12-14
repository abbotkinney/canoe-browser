/* Canoe LWeb node runtime contracts.
 * Host identity, publication authority, and transport are injected capabilities.
 * This module never changes or interprets RP13/RP13E frame contents.
 */
import { resolveReference } from "./lweb-spec-v1.js";
import { sha256Bytes } from "./sha256.js";

export const CAPABILITIES = Object.freeze([
  "telemetry.read", "resource.publish", "bridge.forward",
  "radio.reconfigure", "keys.rotate", "sos.transmit"
]);
const PRIVILEGED = new Set(["bridge.forward","radio.reconfigure","keys.rotate","sos.transmit"]);
const DOMAIN = new TextEncoder().encode("lweb-resource-publication-v1\\0");
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
const isU32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const isU64Safe = n => Number.isSafeInteger(n) && n >= 0;
const bytes = v => v instanceof Uint8Array ? v : new Uint8Array(v);

export class LWebNodeError extends Error {
  constructor(code) { super(code); this.name = "LWebNodeError"; this.code = code; }
}
const fail = code => { throw new LWebNodeError(code); };

export function publicationSigningBytes(pub) {
  const envelope = pub.envelope_19 == null ? null : hex(bytes(pub.envelope_19));
  const canonical = {
    uri: pub.uri, table_hash: pub.table_hash >>> 0,
    dict_crc32: pub.dict_crc32 >>> 0, gateway_id: pub.gateway_id >>> 0,
    key_epoch: pub.key_epoch >>> 0, seq: pub.seq,
    expires_at: pub.expires_at, source_kind: pub.source_kind,
    envelope_19_hex: envelope
  };
  return encoder.encode(JSON.stringify(canonical));
