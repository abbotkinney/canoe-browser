/** Venice Connect stateless reference core.
 * Pure functions only: no filesystem, network, timers, globals, or persistence.
 */
export const OBSERVATION_SCHEMA = "venice-connect.observation/1";
export const CLAIMS = Object.freeze([
  "advertised", "reachable", "authenticated",
  "internet_verified", "local_only", "unavailable"
]);
export const OUTCOMES = Object.freeze([
  "ok", "defer", "refuse", "unavailable", "error"
]);

const isRecord = value =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const parseTime = value => {
  if (typeof value !== "string") return NaN;
  return Date.parse(value);
};

export function validateObservation(input) {
  const errors = [];
  if (!isRecord(input)) return { valid: false, errors: ["observation must be an object"] };
  if (input.schema !== OBSERVATION_SCHEMA) errors.push("unsupported schema");
  for (const key of ["network_id", "source", "observed_at", "expires_at", "claim", "transport"]) {
    if (typeof input[key] !== "string" || input[key].length === 0) errors.push(`missing or invalid ${key}`);
  }
  if (!CLAIMS.includes(input.claim)) errors.push("invalid claim");
  const observed = parseTime(input.observed_at);
  const expires = parseTime(input.expires_at);
  if (!Number.isFinite(observed)) errors.push("invalid observed_at");
  if (!Number.isFinite(expires)) errors.push("invalid expires_at");
  if (Number.isFinite(observed) && Number.isFinite(expires) && expires <= observed) {
    errors.push("expires_at must be later than observed_at");
  }
  if (input.confidence !== undefined &&
      (typeof input.confidence !== "number" || input.confidence < 0 || input.confidence > 1)) {
    errors.push("confidence must be between 0 and 1");
  }
  if (input.attributes !== undefined && !isRecord(input.attributes)) {
    errors.push("attributes must be a plain object");
  }
  return { valid: errors.length === 0, errors };
}

/** Classify one observation against an explicit clock; never mutates input. */
export function projectObservation(input, now) {
  const validation = validateObservation(input);
  if (!validation.valid) {
    return { state: "invalid", usable: false, errors: validation.errors };
  }
  const nowMs = typeof now === "number" ? now : parseTime(now);
  if (!Number.isFinite(nowMs)) {
    return { state: "invalid", usable: false, errors: ["now must be a timestamp"] };
  }
  if (nowMs >= parseTime(input.expires_at)) {
    return { state: "expired", usable: false, source: input.source, network_id: input.network_id };
  }
  return {
    state: input.claim,
    usable: input.claim === "authenticated" || input.claim === "internet_verified" ||
      input.claim === "local_only",
    source: input.source,
    network_id: input.network_id,
    observed_at: input.observed_at,
    expires_at: input.expires_at,
    transport: input.transport,
    confidence: input.confidence ?? null
  };
}

/** Return a deterministic, provenance-preserving projection of many observations. */
export function projectDirectory(observations, now) {
  if (!Array.isArray(observations)) {
    return { valid: false, error: "observations must be an array", entries: [] };
  }
  const entries = observations.map(item => projectObservation(item, now));
  return {
    valid: true,
    entries: entries.sort((a, b) => {
      const leftNetwork = String(a.network_id ?? "");
      const rightNetwork = String(b.network_id ?? "");
      if (leftNetwork !== rightNetwork) return leftNetwork < rightNetwork ? -1 : 1;
      const leftSource = String(a.source ?? "");
      const rightSource = String(b.source ?? "");
      return leftSource === rightSource ? 0 : leftSource < rightSource ? -1 : 1;
    })
  };
}

/** Credential references are opaque handles, never credential material. */
export function validateCredentialReference(ref) {
  if (!isRecord(ref)) return { valid: false, errors: ["credential reference must be an object"] };
  const errors = [];
  if (typeof ref.provider !== "string" || !ref.provider) errors.push("provider is required");
  if (typeof ref.handle !== "string" || !/^[a-z][a-z0-9+.-]*:[^\s]{1,256}$/i.test(ref.handle)) {
    errors.push("handle must be an opaque scheme-prefixed reference");
  }
  for (const forbidden of ["password", "secret", "private_key", "token", "credential"]) {
    if (Object.hasOwn(ref, forbidden)) errors.push(`raw ${forbidden} material is forbidden`);
  }
  return { valid: errors.length === 0, errors };
}

/** Conservative authorization gate; all evidence is supplied on every call. */
export function authorizeConnect(context) {
  if (!isRecord(context)) return { outcome: "refuse", reason: "missing context" };
  if (context.user_requested !== true) return { outcome: "refuse", reason: "user action required" };
  if (context.operator_verified !== true) return { outcome: "defer", reason: "operator identity not verified" };
  if (context.adapter_capable !== true) return { outcome: "unavailable", reason: "adapter capability unavailable" };
  if (context.terms_required === true && context.terms_accepted !== true) {
    return { outcome: "refuse", reason: "operator terms not accepted" };
  }
  if (context.credential_required === true && context.credential_authorized !== true) {
    return { outcome: "defer", reason: "authorized credential unavailable" };
  }
  return { outcome: "ok", reason: "request may be passed to the authorized adapter" };
}
