const { WEB_CONTEXT_RESULTS_LIMIT, WEB_CONTEXT_TTL } = require("../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { decodeHtmlEntities, textFromHtmlFragment } = require("../core/htmlText");
const { fetchWithTimeout } = require("../core/httpClient");

const GOOGLE_SEARCH_API_KEY = String(process.env.GOOGLE_SEARCH_API_KEY || "").trim();
const GOOGLE_SEARCH_CX = String(process.env.GOOGLE_SEARCH_CX || "").trim();

function googleSearchConfigured() {
  return Boolean(GOOGLE_SEARCH_API_KEY && GOOGLE_SEARCH_CX);
}

async function cachedPublicText(url, force = false, ttl = WEB_CONTEXT_TTL, headers = {}) {
  const name = `public-text-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached?.text) return cached.text;
  }
  const response = await fetchWithTimeout(url, {
    timeoutMs: 20000,
    headers: {
      "User-Agent": "Mozilla/5.0 earnings-radar/0.1",
      Accept: "text/html,text/plain,application/xhtml+xml,*/*",
      ...headers
    }
  });
  const text = await response.text();
  await writeCache(name, { text, url, fetchedAt: new Date().toISOString() });
  return text;
}

function parseFredCsv(text, seriesId, label) {
  const lines = String(text || "").trim().split(/\r?\n/);
  if (!/^observation_date,/i.test(lines[0] || "")) return null;
  for (let index = lines.length - 1; index > 0; index -= 1) {
    const [date, rawValue] = lines[index].split(",");
    const value = Number(rawValue);
    if (!date || !Number.isFinite(value)) continue;
    return {
      id: seriesId,
      label,
      date,
      value,
      display: `${value}`,
      source: "FRED"
    };
  }
  return null;
}

async function fetchFredSeries(seriesId, label, force = false) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  const text = await cachedPublicText(url, force, WEB_CONTEXT_TTL, {
    Accept: "text/csv,text/plain,*/*"
  });
  const parsed = parseFredCsv(text, seriesId, label);
  if (!parsed) throw new Error(`FRED ${seriesId} 返回内容不可解析`);
  return { ...parsed, url };
}

function duckDuckGoTargetUrl(href) {
  const decoded = decodeHtmlEntities(href).replace(/^\/\//, "https://");
  try {
    const url = new URL(decoded, "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    return target ? decodeURIComponent(target) : url.href;
  } catch {
    return decoded;
  }
}

function parseDuckDuckGoLiteResults(html, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  const results = [];
  const linkPattern = /<a\b([^>]*\bclass=['"]result-link['"][^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkPattern.exec(html)) && results.length < limit) {
    const href = match[1].match(/\bhref=['"]([^'"]+)['"]/i)?.[1] || "";
    const start = linkPattern.lastIndex;
    const next = html.slice(start).search(/<a[^>]+class=['"]result-link['"]/i);
    const block = next >= 0 ? html.slice(start, start + next) : html.slice(start, start + 1600);
    const snippetMatch = block.match(/<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i);
    const title = textFromHtmlFragment(match[2]);
    const snippet = textFromHtmlFragment(snippetMatch?.[1] || "");
    const url = duckDuckGoTargetUrl(href);
    if (!title || !url) continue;
    results.push({
      title,
      url,
      snippet,
      source: "DuckDuckGo Lite"
    });
  }
  return results;
}

function parseBingResults(html, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  const results = [];
  const h2Pattern = /<h2[^>]*>\s*<a\b([^>]*)>([\s\S]*?)<\/a>\s*<\/h2>([\s\S]*?)(?=<h2\b|<li\b[^>]*class=["']b_algo["']|<\/ol>|$)/gi;
  let match;
  while ((match = h2Pattern.exec(html)) && results.length < limit) {
    const href = match[1].match(/\bhref=(["'])([\s\S]*?)\1/i)?.[2] || "";
    const url = decodeHtmlEntities(href);
    const title = textFromHtmlFragment(match[2]);
    const block = match[3] || "";
    const snippet =
      textFromHtmlFragment(block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || "") ||
      textFromHtmlFragment(block.match(/<div[^>]+class=["']b_caption["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || "");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    if (/bing\.com\/(?:search|images|videos|ck\/)/i.test(url)) continue;
    results.push({
      title,
      url,
      snippet,
      source: "Bing"
    });
  }
  return results;
}

async function fetchDuckDuckGoSearchResults(query, force = false, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const html = await cachedPublicText(url, force, WEB_CONTEXT_TTL, {
    Accept: "text/html,application/xhtml+xml,*/*"
  });
  return {
    query,
    url,
    results: parseDuckDuckGoLiteResults(html, limit)
  };
}

async function fetchBingSearchResults(query, force = false, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  const html = await cachedPublicText(url, force, WEB_CONTEXT_TTL, {
    Accept: "text/html,application/xhtml+xml,*/*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7"
  });
  return {
    query,
    url,
    results: parseBingResults(html, limit)
  };
}

async function fetchGoogleSearchResults(query, force = false, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  if (!googleSearchConfigured()) throw new Error("Google Programmable Search 未配置");
  const safeLimit = Math.max(1, Math.min(10, Number(limit) || WEB_CONTEXT_RESULTS_LIMIT));
  const cacheName = `google-search-${hashKey(`${query}:${safeLimit}`)}.json`;
  if (!force) {
    const cached = await readCache(cacheName, WEB_CONTEXT_TTL);
    if (cached?.results) return cached;
  }
  const url = new URL("https://customsearch.googleapis.com/customsearch/v1");
  url.searchParams.set("key", GOOGLE_SEARCH_API_KEY);
  url.searchParams.set("cx", GOOGLE_SEARCH_CX);
  url.searchParams.set("q", query);
  url.searchParams.set("num", String(safeLimit));
  const response = await fetchWithTimeout(url.href, {
    timeoutMs: 20000,
    headers: { Accept: "application/json" }
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google Search API ${response.status}: ${text.slice(0, 180)}`);
  const payload = JSON.parse(text);
  const result = {
    query,
    url: "https://programmablesearchengine.google.com/",
    results: (Array.isArray(payload.items) ? payload.items : []).slice(0, safeLimit).map((item) => ({
      title: item.title || "",
      url: item.link || "",
      snippet: item.snippet || "",
      source: "Google Programmable Search"
    }))
  };
  await writeCache(cacheName, { ...result, fetchedAt: new Date().toISOString() });
  return result;
}

async function fetchWebSearchResults(query, force = false, limit = WEB_CONTEXT_RESULTS_LIMIT) {
  const failures = [];
  if (googleSearchConfigured()) {
    try {
      const google = await fetchGoogleSearchResults(query, force, limit);
      if (google.results.length) return google;
      failures.push({ source: "Google Programmable Search", reason: "未返回搜索结果" });
    } catch (error) {
      failures.push({ source: "Google Programmable Search", reason: error.message });
    }
  }
  try {
    const duck = await fetchDuckDuckGoSearchResults(query, force, limit);
    if (duck.results.length) return duck;
    failures.push({ source: "DuckDuckGo Lite", reason: "未解析到搜索结果" });
  } catch (error) {
    failures.push({ source: "DuckDuckGo Lite", reason: error.message });
  }
  try {
    const bing = await fetchBingSearchResults(query, force, limit);
    return {
      ...bing,
      fallback: "Bing",
      failures: [...failures, ...(bing.results.length ? [] : [{ source: "Bing", reason: "未解析到搜索结果" }])]
    };
  } catch (error) {
    return {
      query,
      url: "",
      results: [],
      error: [...failures, { source: "Bing", reason: error.message }]
        .map((item) => `${item.source}: ${item.reason}`)
        .join("; ")
    };
  }
}

function flattenWebSearchResults(searches = []) {
  const webResults = [];
  const failures = [];
  for (const item of searches || []) {
    const query = item?.query || item?.item || "";
    if (item?.error) {
      failures.push({ query, reason: item.error });
      continue;
    }
    if (Array.isArray(item?.failures)) {
      for (const failure of item.failures) {
        failures.push({ query, reason: failure.reason || String(failure), source: failure.source || "" });
      }
    }
    const results = Array.isArray(item?.results) ? item.results : [];
    if (!Array.isArray(item?.results)) {
      failures.push({ query, reason: "搜索结果结构缺少 results 数组" });
    }
    for (const result of results) {
      webResults.push({ ...result, query });
    }
  }
  return {
    webResults: webResults.slice(0, WEB_CONTEXT_RESULTS_LIMIT),
    failures
  };
}

module.exports = {
  cachedPublicText,
  parseFredCsv,
  fetchFredSeries,
  duckDuckGoTargetUrl,
  parseDuckDuckGoLiteResults,
  parseBingResults,
  fetchDuckDuckGoSearchResults,
  fetchBingSearchResults,
  fetchGoogleSearchResults,
  googleSearchConfigured,
  fetchWebSearchResults,
  flattenWebSearchResults
};
