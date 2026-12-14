/* LWeb v1 canonical cartridge bytes and local reference resolution.
 * No DNS, HTTP, network, or operating-system URI dispatch is performed here.
 */
const encoder = new TextEncoder();
const UINT = /^(?:0|[1-9][0-9]*)$/;
const HASH = /^[0-9a-f]{8}$/;
const B64URL_26 = /^[A-Za-z0-9_-]{26}$/;

export class LWebSpecError extends Error {
  constructor(code) {
    super(code);
    this.name = "LWebSpecError";
    this.code = code;
  }
}

function fail(code) {
  throw new LWebSpecError(code);
}

function exactInteger(value, field) {
  if (!Number.isSafeInteger(value)) throw new TypeError(field + " must be a safe integer");
  return value;
}

function validUnicodeString(value, field) {
  if (typeof value !== "string") throw new TypeError(field + " must be a string");
  // Reject lone UTF-16 surrogates rather than silently replacing them during UTF-8 encoding.
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new TypeError(field + " contains invalid Unicode");
      i++;
    } else if (c >= 0xDC00 && c <= 0xDFFF) {
      throw new TypeError(field + " contains invalid Unicode");
    }
  }
  return value;
}

export function canonicalAnchorsBytes(anchors) {
  if (!Array.isArray(anchors)) throw new TypeError("anchors must be an array");
  const seen = new Set();
  const rows = anchors.map(anchor => {
    if (!anchor || typeof anchor !== "object" || Array.isArray(anchor)) throw new TypeError("anchor must be an object");
    const keys = Object.keys(anchor).sort();
    if (keys.join(",") !== "id,lat_e7,lon_e7,name") {
      throw new TypeError("anchor keys must be exactly id, lat_e7, lon_e7, name");
    }
    const id = exactInteger(anchor.id, "id");
    const lat = exactInteger(anchor.lat_e7, "lat_e7");
    const lon = exactInteger(anchor.lon_e7, "lon_e7");
    const name = validUnicodeString(anchor.name, "name");
    if (id < 0 || seen.has(id)) throw new TypeError("anchor IDs must be unique non-negative integers");
    seen.add(id);
    return { id, lat_e7: lat, lon_e7: lon, name };
  }).sort((a, b) => a.id - b.id);

  // Construct each record in the normative fixed key order; do not serialize the input object.
  const text = "[" + rows.map(a =>
    '{"id":' + String(a.id) +
    ',"lat_e7":' + String(a.lat_e7) +
    ',"lon_e7":' + String(a.lon_e7) +
    ',"name":' + JSON.stringify(a.name) + "}"
  ).join(",") + "]";
  return encoder.encode(text);
}

export function canonicalStatesBytes(states) {
  if (!states || typeof states !== "object" || Array.isArray(states)) {
    throw new TypeError("states must be an object");
  }
  const rows = Object.entries(states).map(([key, label]) => {
    if (!UINT.test(key)) throw new TypeError("state IDs must be canonical unsigned decimal strings");
    if (typeof label !== "string") throw new TypeError("state labels must be strings");
    const id = Number(key);
    if (!Number.isSafeInteger(id)) throw new TypeError("state ID exceeds safe integer range");
    return [id, validUnicodeString(label, "state label")];
  }).sort((a, b) => a[0] - b[0]);

  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1][0] === rows[i][0]) throw new TypeError("duplicate numeric state ID");
  }
  const text = "{" + rows.map(([id, label]) =>
    JSON.stringify(String(id)) + ":" + JSON.stringify(label)
  ).join(",") + "}";
  return encoder.encode(text);
}

function parsePath(path) {
  if (path === "" || path === "/") return { kind: "cartridge" };
  let match = /^\/a\/(0|[1-9][0-9]*)$/.exec(path);
  if (match) return { kind: "anchor", anchor_id: Number(match[1]) };
  match = /^\/a\/(0|[1-9][0-9]*)\/s\/(0|[1-9][0-9]*)$/.exec(path);
  if (match) return { kind: "state", anchor_id: Number(match[1]), state_id: Number(match[2]) };
  match = /^\/g\/(0|[1-9][0-9]*)$/.exec(path);
  if (match) return { kind: "gateway", gateway_id: Number(match[1]) };
  fail("ERR_SYNTAX");
}

function resolveParsed(tableHash, path, registry) {
  if (!HASH.test(tableHash)) fail("ERR_SYNTAX");
  const table = registry?.tables?.[tableHash];
  if (!table) fail("ERR_UNKNOWN_TABLE");
  const parsed = parsePath(path);
  if (parsed.kind === "cartridge") return { kind: "cartridge", table_hash: tableHash };
  if (parsed.kind === "anchor") {
    if (!table.anchor_ids?.includes(parsed.anchor_id)) fail("ERR_UNKNOWN_ANCHOR");
    return { kind: "anchor", table_hash: tableHash, anchor_id: parsed.anchor_id };
  }
  if (parsed.kind === "state") {
    if (!table.anchor_ids?.includes(parsed.anchor_id)) fail("ERR_UNKNOWN_ANCHOR");
    if (!table.state_ids?.includes(parsed.state_id)) fail("ERR_UNKNOWN_STATE");
    return { kind: "state", table_hash: tableHash, anchor_id: parsed.anchor_id, state_id: parsed.state_id };
  }
  if (!table.gateway_ids?.includes(parsed.gateway_id)) fail("ERR_UNKNOWN_GATEWAY");
  return { kind: "gateway", table_hash: tableHash, gateway_id: parsed.gateway_id };
}

export function resolveReference(reference, registry) {
  if (typeof reference !== "string") fail("ERR_SYNTAX");
  if (reference.startsWith("lweb://")) {
    const match = /^lweb:\/\/([0-9a-f]{8})(.*)$/.exec(reference);
    if (!match) fail("ERR_SYNTAX");
    return resolveParsed(match[1], match[2], registry);
  }
  if (reference.startsWith("@")) {
    const match = /^@([a-z0-9-]+)(\/.*)?$/.exec(reference);
    if (!match) fail("ERR_SYNTAX");
    const tableHash = registry?.aliases?.[match[1]];
    if (!tableHash) fail("ERR_UNKNOWN_ALIAS");
    const suffix = match[2] || "";
    let path = "";
    if (suffix) {
      let target = /^\/a(0|[1-9][0-9]*)(?::s(0|[1-9][0-9]*))?$/.exec(suffix);
      if (target) {
        path = "/a/" + target[1] + (target[2] === undefined ? "" : "/s/" + target[2]);
      } else {
        target = /^\/g(0|[1-9][0-9]*)$/.exec(suffix);
        if (!target) fail("ERR_SYNTAX");
        path = "/g/" + target[1];
      }
    }
    return resolveParsed(tableHash, path, registry);
  }
  fail("ERR_SYNTAX");
}

export function resolveCanoeRoute(route, registry) {
  if (typeof route !== "string" || !route.startsWith("#lweb=")) fail("ERR_SYNTAX");
  return resolveReference("lweb://" + route.slice(6), registry);
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function decodeWireFragment(fragment) {
  if (typeof fragment !== "string" || !fragment.startsWith("#x256=")) fail("ERR_INVALID_FRAME");
  const encoded = fragment.slice(6);
  if (!B64URL_26.test(encoded)) fail("ERR_INVALID_FRAME");
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/") + "==");
    const frame = Uint8Array.from(binary, c => c.charCodeAt(0));
    if (frame.length !== 19 || bytesToBase64Url(frame) !== encoded) fail("ERR_INVALID_FRAME");
    return frame;
  } catch (error) {
    if (error instanceof LWebSpecError) throw error;
    fail("ERR_INVALID_FRAME");
  }
}

export function encodeWireFragment(frame) {
  const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (bytes.length !== 19) fail("ERR_INVALID_FRAME");
  return "#x256=" + bytesToBase64Url(bytes);
}


export function crc32Ieee(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
