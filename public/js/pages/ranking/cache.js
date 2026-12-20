import { currentMarket } from "../../core/market.js";

const LOCAL_RANKING_CACHE_VERSION = 11;
const LOCAL_RANKING_CACHE_PREFIX = "earningsRadar.rankingPayload";

function hashText(value) {
  let hash = 2166136261;
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function localRankingCacheKeys(query) {
  const base = `${LOCAL_RANKING_CACHE_PREFIX}.v${LOCAL_RANKING_CACHE_VERSION}.${currentMarket()}`;
  return {
    exact: `${base}.${hashText(query)}`,
    latest: `${base}.latest`
  };
}

function parseLocalRankingEnvelope(raw) {
  if (!raw) return null;
  try {
    const envelope = JSON.parse(raw);
    if (envelope.version !== LOCAL_RANKING_CACHE_VERSION) return null;
    if (envelope.market !== currentMarket()) return null;
    if (!envelope.payload?.rows || !envelope.payload?.totals) return null;
    return envelope;
  } catch {
    return null;
  }
}

function localPayloadFromEnvelope(envelope, query) {
  return {
    ...envelope.payload,
    cache: "local",
    localSavedAt: envelope.savedAt,
    localCacheMatch: envelope.query === query ? "exact" : "latest"
  };
}

export function readLocalRankingCache(query) {
  try {
    const keys = localRankingCacheKeys(query);
    const exact = parseLocalRankingEnvelope(localStorage.getItem(keys.exact));
    if (exact) return localPayloadFromEnvelope(exact, query);
    const latest = parseLocalRankingEnvelope(localStorage.getItem(keys.latest));
    if (latest) return localPayloadFromEnvelope(latest, query);
  } catch {
    return null;
  }
  return null;
}

function pruneLocalRankingCaches() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(`${LOCAL_RANKING_CACHE_PREFIX}.`))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore storage failures; the live request result can still render normally.
  }
}

export function writeLocalRankingCache(payload, query) {
  if (!payload?.rows || !payload?.totals) return;
  const cleanPayload = { ...payload };
  delete cleanPayload.localSavedAt;
  delete cleanPayload.localCacheMatch;
  const envelope = {
    version: LOCAL_RANKING_CACHE_VERSION,
    market: currentMarket(),
    query,
    savedAt: new Date().toISOString(),
    payload: cleanPayload
  };
  const body = JSON.stringify(envelope);
  const keys = localRankingCacheKeys(query);
  try {
    localStorage.setItem(keys.exact, body);
    localStorage.setItem(keys.latest, body);
  } catch {
    pruneLocalRankingCaches();
    try {
      localStorage.setItem(keys.exact, body);
      localStorage.setItem(keys.latest, body);
    } catch {
      // Local cache is best-effort; keep the freshly rendered data even if persistence fails.
    }
  }
}

export function rankingCacheLabel(cache) {
  if (cache === "fresh") return "已刷新";
  if (cache === "local") return "本地缓存";
  return "缓存";
}
