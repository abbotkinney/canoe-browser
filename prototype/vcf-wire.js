(function (root) {
  "use strict";
  const HEADER_SIZE = 13;
  const KIND = Object.freeze({
    BLOB: 0x04,
    BLOB_CHUNK: 0x06,
    VCF_ANNOUNCE: 0x12,
    VCF_INQUIRE: 0x13,
    VCF_LOCATE: 0x14,
    VCF_CAPABILITIES: 0x15,
    VCF_STATUS: 0x16
  });
  const TLV = Object.freeze({ LOCATOR: 0x01, FORWARD_SUBJECT: 0x02, REVERSE_SUBJECT: 0x03 });
  const MAX_U64 = 0xffffffffffffffffn;

  function byte(value, name) {
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError(name + " must be an unsigned byte");
    return value;
  }
  function asBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    throw new TypeError("payload/value must be Uint8Array or ArrayBuffer");
  }
  function hashValue(value) {
    const n = typeof value === "bigint" ? value : BigInt(value);
    if (n < 0n || n > MAX_U64) throw new RangeError("subjectHash must fit unsigned 64-bit");
    return n;
  }
  function encodeFrame(fields) {
    const payload = asBytes(fields.payload || new Uint8Array(0));
    const out = new Uint8Array(HEADER_SIZE + payload.length);
    const view = new DataView(out.buffer);
    out[0] = byte(fields.source, "source");
    out[1] = byte(fields.destination, "destination");
    out[2] = byte(fields.spreadingFactor, "spreadingFactor");
    out[3] = byte(fields.bandwidth, "bandwidth");
    view.setBigUint64(4, hashValue(fields.subjectHash), true);
    out[12] = byte(fields.messageKind, "messageKind");
    out.set(payload, HEADER_SIZE);
    return out;
  }
  function decodeFrame(input) {
    const bytes = asBytes(input);
    if (bytes.length < HEADER_SIZE) throw new RangeError("frame shorter than 13-byte header");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return Object.freeze({
      source: view.getUint8(0),
      destination: view.getUint8(1),
      spreadingFactor: view.getUint8(2),
      bandwidth: view.getUint8(3),
      subjectHash: view.getBigUint64(4, true),
      messageKind: view.getUint8(12),
      payload: bytes.slice(HEADER_SIZE)
    });
  }
  function encodeAnnouncePayload(flags) {
    byte(flags, "announce flags");
    if (flags & 0xf8) throw new RangeError("reserved ANNOUNCE flag bits must be zero");
    return new Uint8Array([flags]);
  }
  function encodeInquirePayload() { return new Uint8Array(0); }
  function writeU16LE(value) {
    if (!Number.isInteger(value) || value < 0 || value > 65535) throw new RangeError("TLV length exceeds 16-bit range");
    return new Uint8Array([value & 255, (value >>> 8) & 255]);
  }
  function u64BytesLE(value) {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigUint64(0, hashValue(value), true);
    return out;
  }
  function concat(parts) {
    const size = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(size);
    let offset = 0;
    for (const p of parts) { out.set(p, offset); offset += p.length; }
    return out;
  }
  function tlv(type, value) {
    const v = asBytes(value);
    return concat([new Uint8Array([byte(type, "TLV type")]), writeU16LE(v.length), v]);
  }
  function encodeLocatePayload(options) {
    const locator = asBytes(options.locatorBytes || new Uint8Array(0));
    const locatorValue = concat([new Uint8Array([byte(options.locatorType, "locatorType")]), locator]);
    const parts = [tlv(TLV.LOCATOR, locatorValue)];
    if (options.forwardSubjectHash !== undefined && options.forwardSubjectHash !== null)
      parts.push(tlv(TLV.FORWARD_SUBJECT, u64BytesLE(options.forwardSubjectHash)));
    if (options.reverseSubjectHash !== undefined && options.reverseSubjectHash !== null)
      parts.push(tlv(TLV.REVERSE_SUBJECT, u64BytesLE(options.reverseSubjectHash)));
    return concat(parts);
  }
  function decodeLocatePayload(input) {
    const bytes = asBytes(input);
    let offset = 0, locator = null, forward = null, reverse = null;
    while (offset < bytes.length) {
      if (bytes.length - offset < 3) throw new RangeError("truncated TLV header");
      const type = bytes[offset++];
      const length = bytes[offset] | (bytes[offset + 1] << 8); offset += 2;
      if (length > bytes.length - offset) throw new RangeError("TLV length exceeds remaining payload");
      const value = bytes.slice(offset, offset + length); offset += length;
      if (type === TLV.LOCATOR) {
        if (locator !== null) throw new Error("duplicate LOCATOR TLV");
        if (value.length < 1) throw new RangeError("LOCATOR TLV requires locator-type byte");
        locator = { type: value[0], bytes: value.slice(1) };
      } else if (type === TLV.FORWARD_SUBJECT) {
        if (forward !== null) throw new Error("duplicate FORWARD_SUBJECT TLV");
        if (value.length !== 8) throw new RangeError("FORWARD_SUBJECT must be 8 bytes");
        forward = new DataView(value.buffer, value.byteOffset, 8).getBigUint64(0, true);
      } else if (type === TLV.REVERSE_SUBJECT) {
        if (reverse !== null) throw new Error("duplicate REVERSE_SUBJECT TLV");
        if (value.length !== 8) throw new RangeError("REVERSE_SUBJECT must be 8 bytes");
        reverse = new DataView(value.buffer, value.byteOffset, 8).getBigUint64(0, true);
      }
      // Unknown TLV types are skipped by their declared length.
    }
    if (locator === null) throw new Error("successful LOCATE payload requires exactly one LOCATOR TLV");
    return Object.freeze({ locatorType: locator.type, locatorBytes: locator.bytes, forwardSubjectHash: forward, reverseSubjectHash: reverse });
  }

  const STATUS = Object.freeze({ NOT_AVAILABLE: 0x01, AMBIGUOUS: 0x02, UNSUPPORTED: 0x03 });
  function encodeCapabilitiesPayload(options) {
    const major = byte(options.major, "profile major");
    const minor = byte(options.minor, "profile minor");
    const features = Number(options.features);
    const maxPayload = Number(options.maxPayload);
    const kinds = Number(options.kinds);
    if (!Number.isInteger(features) || features < 0 || features > 0xffffffff) throw new RangeError("features must be u32");
    if (!Number.isInteger(maxPayload) || maxPayload < 0 || maxPayload > 65535) throw new RangeError("maxPayload must be u16");
    if (!Number.isInteger(kinds) || kinds < 0 || kinds > 65535) throw new RangeError("kinds must be u16");
    const out = new Uint8Array(14); out.set([0x56,0x43,0x46,0x31,major,minor]);
    const view = new DataView(out.buffer); view.setUint32(6, features, true); view.setUint16(10, maxPayload, true); view.setUint16(12, kinds, true);
    return out;
  }
  function decodeCapabilitiesPayload(input) {
    const b = asBytes(input);
    if (b.length !== 14 || b[0] !== 0x56 || b[1] !== 0x43 || b[2] !== 0x46 || b[3] !== 0x31) throw new Error("invalid VCF capability payload");
    if (b[4] !== 1) throw new Error("unsupported VCF major version");
    const v = new DataView(b.buffer,b.byteOffset,b.byteLength);
    return Object.freeze({ major:b[4], minor:b[5], features:v.getUint32(6,true), maxPayload:v.getUint16(10,true), kinds:v.getUint16(12,true) });
  }
  function capabilitiesFrame(fields, capabilities) {
    return encodeFrame(Object.assign({},fields,{messageKind:KIND.VCF_CAPABILITIES,payload:encodeCapabilitiesPayload(capabilities)}));
  }
  function encodeStatusPayload(status) {
    byte(status,"status");
    if (status < STATUS.NOT_AVAILABLE || status > STATUS.UNSUPPORTED) throw new RangeError("unknown VCF status");
    return new Uint8Array([status]);
  }
  function decodeStatusPayload(input) {
    const b=asBytes(input);
    if (b.length !== 1) throw new Error("VCF_STATUS payload must be exactly one byte");
    if (b[0] < STATUS.NOT_AVAILABLE || b[0] > STATUS.UNSUPPORTED) throw new Error("unknown VCF status");
    return b[0];
  }
  function statusFrame(fields,status) {
    return encodeFrame(Object.assign({},fields,{messageKind:KIND.VCF_STATUS,payload:encodeStatusPayload(status)}));
  }

  function announceFrame(fields, flags) {
    return encodeFrame(Object.assign({}, fields, { messageKind: KIND.VCF_ANNOUNCE, payload: encodeAnnouncePayload(flags) }));
  }
  function inquireFrame(fields) {
    return encodeFrame(Object.assign({}, fields, { messageKind: KIND.VCF_INQUIRE, payload: encodeInquirePayload() }));
  }
  function locateFrame(fields, locator) {
    return encodeFrame(Object.assign({}, fields, { messageKind: KIND.VCF_LOCATE, payload: encodeLocatePayload(locator) }));
  }

  root.VCFWire = Object.freeze({
    HEADER_SIZE, KIND, TLV, encodeFrame, decodeFrame,
    encodeAnnouncePayload, encodeInquirePayload, encodeLocatePayload, decodeLocatePayload,
    announceFrame, inquireFrame, locateFrame,
    STATUS, encodeCapabilitiesPayload, decodeCapabilitiesPayload, capabilitiesFrame,
    encodeStatusPayload, decodeStatusPayload, statusFrame
  });
})(typeof window !== "undefined" ? window : globalThis);
