const { CALENDAR_TTL } = require("../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { fetchWithTimeout } = require("../core/httpClient");

async function fetchNasdaqJson(url) {
  const response = await fetchWithTimeout(url, {
    timeoutMs: 18000,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      Accept: "application/json, text/plain, */*",
      Origin: "https://www.nasdaq.com",
      Referer: "https://www.nasdaq.com/market-activity/earnings"
    }
  });
  return response.json();
}

async function cachedNasdaqJson(url, force = false, ttl = CALENDAR_TTL) {
  const name = `nasdaq-json-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached) return cached;
  }
  const payload = await fetchNasdaqJson(url);
  await writeCache(name, payload);
  return payload;
}

module.exports = {
  fetchNasdaqJson,
  cachedNasdaqJson
};
