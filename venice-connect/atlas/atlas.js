import { OBSERVATION_SCHEMA, validateObservation } from "../core/stateless.js";

const MAX_OBSERVATIONS = 5000;
const MAX_FEED_BYTES = 1024 * 1024;

/** Stateless feed parser/merger. Caller owns the in-memory observation list. */
export function parseAtlasFeed(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Feed must be a JSON object." };
  }
  if (input.schema !== "venice-connect.atlas/1") {
    return { ok: false, error: "Unsupported Atlas feed schema." };
  }
  if (!Array.isArray(input.observations)) {
    return { ok: false, error: "Feed observations must be an array." };
  }
  if (input.observations.length > MAX_OBSERVATIONS) {
    return { ok: false, error: "Feed contains too many observations." };
  }
  const valid = [];
  const rejected = [];
  input.observations.forEach((observation, index) => {
    const check = validateObservation(observation);
    if (check.valid) valid.push(structuredClone(observation));
    else rejected.push({ index, errors: check.errors });
  });
  return {
    ok: true,
    publisher: typeof input.publisher === "string" ? input.publisher : "unidentified publisher",
    published_at: typeof input.published_at === "string" ? input.published_at : null,
    observations: valid,
    rejected
  };
}

export function createNetworkAtlas(initial = []) {
  let observations = [];
  const importText = text => {
    if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_FEED_BYTES) {
      return { ok: false, error: "Feed must be text no larger than 1 MiB." };
    }
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { return { ok: false, error: "Feed is not valid JSON." }; }
    const result = parseAtlasFeed(parsed);
    if (!result.ok) return result;
    observations = mergeObservations(observations, result.observations);
    return { ok: true, accepted: result.observations.length, rejected: result.rejected };
  };
  if (initial.length) observations = mergeObservations([], initial);
  return {
    importText,
    clear: () => { observations = []; },
    get observations() { return observations.map(item => structuredClone(item)); }
  };
}

export function mergeObservations(existing, incoming) {
  const byKey = new Map();
  for (const item of [...existing, ...incoming]) {
    if (item?.schema !== OBSERVATION_SCHEMA || !validateObservation(item).valid) continue;
    const key = [item.network_id, item.source, item.claim, item.observed_at].join("|");
    byKey.set(key, structuredClone(item));
  }
  return [...byKey.values()].sort((a, b) => {
    const ak = `${a.network_id}| ${a.source}|${a.claim}|${a.observed_at}`;
    const bk = `${b.network_id}| ${b.source}|${b.claim}|${b.observed_at}`;
    return ak === bk ? 0 : ak < bk ? -1 : 1;
  }).slice(-MAX_OBSERVATIONS);
}

export function validateFeedUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return { valid: false, error: "Only HTTPS feed and provider URLs are accepted." };
    if (url.username || url.password) return { valid: false, error: "URLs must not contain embedded credentials." };
    return { valid: true, url: url.href };
  } catch { return { valid: false, error: "Enter a valid HTTPS URL." }; }
}
