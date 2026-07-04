const { SEC_USER_AGENT } = require("../config/runtime");
const { SEC_REQUEST_DELAY_MS, SEC_TTL, TEXT_TTL } = require("../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { delay, fetchWithTimeout } = require("../core/httpClient");

let secQueue = Promise.resolve();

async function secFetch(url, type = "json") {
  const ticket = secQueue.then(async () => {
    await delay(SEC_REQUEST_DELAY_MS);
  });
  secQueue = ticket.catch(() => undefined);
  await ticket;
  const response = await fetchWithTimeout(url, {
    timeoutMs: 25000,
    headers: {
      "User-Agent": SEC_USER_AGENT,
      Accept:
        type === "json"
          ? "application/json, text/plain, */*"
          : "text/html,application/xhtml+xml,text/plain,*/*"
    }
  });
  return type === "json" ? response.json() : response.text();
}

async function cachedSecJson(url, force = false, ttl = SEC_TTL) {
  const name = `sec-json-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached) return cached;
  }
  const payload = await secFetch(url, "json");
  await writeCache(name, payload);
  return payload;
}

async function cachedSecText(url, force = false, ttl = TEXT_TTL) {
  const name = `sec-text-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached?.text) return cached.text;
  }
  const text = await secFetch(url, "text");
  await writeCache(name, { text, url, fetchedAt: new Date().toISOString() });
  return text;
}

module.exports = {
  secFetch,
  cachedSecJson,
  cachedSecText
};
