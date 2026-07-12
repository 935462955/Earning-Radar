const { CALENDAR_TTL } = require("../config/serviceSettings");
const { mapLimit } = require("../core/async");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { fetchWithTimeout } = require("../core/httpClient");

function eastmoneyReferer(url) {
  if (String(url).includes("emweb.securities.eastmoney.com")) {
    return "https://emweb.securities.eastmoney.com/";
  }
  if (String(url).includes("quote.eastmoney.com") || String(url).includes("push2.eastmoney.com")) {
    return "https://quote.eastmoney.com/center/gridlist.html";
  }
  return "https://data.eastmoney.com/";
}

async function fetchEastmoneyJson(url) {
  const response = await fetchWithTimeout(url, {
    timeoutMs: 20000,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      Accept: "application/json, text/plain, */*",
      Referer: eastmoneyReferer(url)
    }
  });
  return response.json();
}

async function cachedEastmoneyJson(url, force = false, ttl = CALENDAR_TTL) {
  const name = `eastmoney-json-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached) return cached;
  }
  const payload = await fetchEastmoneyJson(url);
  await writeCache(name, payload);
  return payload;
}

async function cachedEastmoneyJsonWithStats(url, force = false, ttl = CALENDAR_TTL) {
  const name = `eastmoney-json-${hashKey(url)}.json`;
  if (!force) {
    const cached = await readCache(name, ttl);
    if (cached) return { payload: cached, apiCalls: 0, cache: "hit" };
  }
  const payload = await fetchEastmoneyJson(url);
  await writeCache(name, payload);
  return { payload, apiCalls: 1, cache: "fresh" };
}

function eastmoneyDataUrl(reportName, params = {}) {
  const query = new URLSearchParams({
    pageNumber: "1",
    pageSize: "500",
    sortColumns: "NOTICE_DATE,SECURITY_CODE",
    sortTypes: "-1,1",
    source: "WEB",
    client: "WEB",
    reportName,
    columns: "ALL",
    ...params
  });
  return `https://datacenter-web.eastmoney.com/api/data/v1/get?${query.toString()}`;
}

function eastmoneySecuritiesUrl(reportName, params = {}) {
  const query = new URLSearchParams({
    reportName,
    columns: "ALL",
    quoteColumns: "",
    pageNumber: "1",
    pageSize: "200",
    source: "F10",
    client: "PC",
    ...params
  });
  return `https://datacenter.eastmoney.com/securities/api/data/v1/get?${query.toString()}`;
}

function eastmoneyAnnouncementUrl(params = {}) {
  const query = new URLSearchParams({
    sr: "-1",
    page_size: "100",
    page_index: "1",
    ann_type: "A",
    client_source: "web",
    f_node: "0",
    s_node: "0",
    ...params
  });
  return `https://np-anotice-stock.eastmoney.com/api/security/ann?${query.toString()}`;
}

async function fetchEastmoneyPaged(reportName, params = {}, force = false) {
  const pageSize = Number(params.pageSize || 500);
  const firstUrl = eastmoneyDataUrl(reportName, { ...params, pageNumber: "1", pageSize });
  const first = await cachedEastmoneyJson(firstUrl, force);
  const result = first?.result || {};
  const rows = [...(result.data || [])];
  const pages = Math.min(Number(result.pages || 1), 50);
  if (pages <= 1) return rows;
  const rest = await mapLimit(
    Array.from({ length: pages - 1 }, (_, index) => index + 2),
    4,
    async (pageNumber) => {
      const url = eastmoneyDataUrl(reportName, { ...params, pageNumber, pageSize });
      return cachedEastmoneyJson(url, force);
    }
  );
  for (const page of rest) {
    if (page?.error) continue;
    rows.push(...(page?.result?.data || []));
  }
  return rows;
}

async function fetchEastmoneyPagedWithStats(reportName, params = {}, force = false, ttl = CALENDAR_TTL) {
  const pageSize = Number(params.pageSize || 500);
  const firstUrl = eastmoneyDataUrl(reportName, { ...params, pageNumber: "1", pageSize });
  const firstResult = await cachedEastmoneyJsonWithStats(firstUrl, force, ttl);
  const result = firstResult.payload?.result || {};
  const rows = [...(result.data || [])];
  const pages = Math.min(Number(result.pages || 1), 50);
  let apiCalls = firstResult.apiCalls;
  if (pages <= 1) return { rows, pages, apiCalls };
  const rest = await mapLimit(
    Array.from({ length: pages - 1 }, (_, index) => index + 2),
    4,
    async (pageNumber) => {
      const url = eastmoneyDataUrl(reportName, { ...params, pageNumber, pageSize });
      return cachedEastmoneyJsonWithStats(url, force, ttl);
    }
  );
  for (const page of rest) {
    if (page?.error) continue;
    apiCalls += page.apiCalls || 0;
    rows.push(...(page.payload?.result?.data || []));
  }
  return { rows, pages, apiCalls };
}

module.exports = {
  eastmoneyReferer,
  fetchEastmoneyJson,
  cachedEastmoneyJson,
  cachedEastmoneyJsonWithStats,
  eastmoneyDataUrl,
  eastmoneySecuritiesUrl,
  eastmoneyAnnouncementUrl,
  fetchEastmoneyPaged,
  fetchEastmoneyPagedWithStats
};
