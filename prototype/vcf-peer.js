(function (root) {
  "use strict";
  const W = root.VCFWire;
  if (!W) throw new Error("Load vcf-wire.js before vcf-peer.js");
  const STATUS = Object.freeze({ NOT_AVAILABLE: 1, AMBIGUOUS: 2, UNSUPPORTED: 3 });
  const FEATURES = Object.freeze({ LOCATOR: 1, TRAVERSAL: 2, CONTENT_TRANSFER: 4 });
  const REQUIRED_KINDS = 0x1f;
  function Peer(options) {
    this.id = options.id;
    this.remoteId = options.remoteId;
    this.records = new Map();
    this.localCaps = options.capabilities || { major: 1, minor: 0, features: 7, maxPayload: 512, kinds: 31 };
    this.remoteCaps = null;
    this.sentCapabilities = false;
    for (const record of (options.records || [])) {
      const key = String(record.subjectHash);
      const existing = this.records.get(key) || [];
      existing.push(record);
      this.records.set(key, existing);
    }
  }
  Peer.prototype.advertise = function () {
    this.sentCapabilities = true;
    return W.capabilitiesFrame({ source: this.id, destination: this.remoteId, spreadingFactor: 0, bandwidth: 0, subjectHash: 0n }, this.localCaps);
  };
  Peer.prototype.isNegotiated = function () {
    if (!this.sentCapabilities || !this.remoteCaps) return false;
    return this.localCaps.major === this.remoteCaps.major &&
      (this.localCaps.features & this.remoteCaps.features & FEATURES.LOCATOR) !== 0 &&
      (this.localCaps.kinds & this.remoteCaps.kinds & REQUIRED_KINDS) === REQUIRED_KINDS;
  };
  Peer.prototype.negotiatedCapabilities = function () {
    if (!this.isNegotiated()) return null;
    return Object.freeze({
      major: this.localCaps.major,
      minor: Math.min(this.localCaps.minor, this.remoteCaps.minor),
      features: this.localCaps.features & this.remoteCaps.features,
      kinds: this.localCaps.kinds & this.remoteCaps.kinds,
      maxPayload: Math.min(this.localCaps.maxPayload, this.remoteCaps.maxPayload)
    });
  };
  Peer.prototype.receive = function (input) {
    const frame = W.decodeFrame(input);
    if (frame.source !== this.remoteId || frame.destination !== this.id) throw new Error("frame route does not target this peer");
    if (frame.messageKind === W.KIND.VCF_CAPABILITIES) {
      if (frame.subjectHash !== 0n) throw new Error("capability frame subject hash must be zero");
      this.remoteCaps = W.decodeCapabilitiesPayload(frame.payload);
      return null;
    }
    if (!this.isNegotiated()) throw new Error("VCF operation received before capability negotiation");
    const negotiatedMax = this.negotiatedCapabilities().maxPayload;
    if (frame.payload.length > negotiatedMax) throw new Error("payload exceeds negotiated peer limit");
    if (frame.messageKind === W.KIND.VCF_INQUIRE) {
      if (frame.payload.length !== 0) throw new Error("INQUIRE payload must be empty");
      const matches = this.records.get(String(frame.subjectHash)) || [];
      const reply = { source: this.id, destination: this.remoteId, spreadingFactor: frame.spreadingFactor, bandwidth: frame.bandwidth, subjectHash: frame.subjectHash };
      if (matches.length === 0) return W.statusFrame(reply, STATUS.NOT_AVAILABLE);
      if (matches.length > 1) return W.statusFrame(reply, STATUS.AMBIGUOUS);
      const record = matches[0];
      return W.locateFrame(reply, {
        locatorType: record.locatorType,
        locatorBytes: record.locatorBytes,
        forwardSubjectHash: record.forwardSubjectHash,
        reverseSubjectHash: record.reverseSubjectHash
      });
    }
    return null;
  };
  Peer.prototype.acceptReply = function (input, request) {
    if (!this.isNegotiated()) throw new Error("cannot accept VCF reply before capability negotiation");
    const frame = W.decodeFrame(input);
    if (frame.source !== request.destination || frame.destination !== request.source ||
        frame.subjectHash !== request.subjectHash) throw new Error("reply route/subject does not match inquiry");
    if (frame.messageKind === W.KIND.VCF_STATUS) return { status: W.decodeStatusPayload(frame.payload) };
    if (frame.messageKind === W.KIND.VCF_LOCATE) return { status: 0, locator: W.decodeLocatePayload(frame.payload) };
    throw new Error("unexpected reply kind");
  };
  root.VCFPeer = Object.freeze({ Peer, STATUS, FEATURES });
})(typeof window !== "undefined" ? window : globalThis);
