const { PDFParse } = require("pdf-parse");

const { SEC_USER_AGENT } = require("../config/runtime");
const { TEXT_TTL } = require("../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { clampNumber } = require("../core/number");
const { normalizeSignalText } = require("../core/text");
const { fetchWithTimeout } = require("../core/httpClient");

async function cachedPdfText(url, force = false, ttl = TEXT_TTL, options = {}) {
  const first = clampNumber(options.first, 1, 1, 500);
  const last = clampNumber(options.last, 45, first, 500);
  const name = `pdf-text-${hashKey(`${url}:${first}:${last}`)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached?.text) return cached.text;
  }
  const response = await fetchWithTimeout(url, {
    timeoutMs: 60000,
    headers: {
      "User-Agent": SEC_USER_AGENT,
      Accept: "application/pdf,*/*"
    }
  });
  const data = new Uint8Array(await response.arrayBuffer());
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText({ first, last });
    const text = normalizeSignalText(result.text || "");
    await writeCache(name, {
      text,
      url,
      first,
      last,
      pages: result.total || null,
      fetchedAt: new Date().toISOString()
    });
    return text;
  } finally {
    await parser.destroy?.();
  }
}

module.exports = {
  cachedPdfText
};
