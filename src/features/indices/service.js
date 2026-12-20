const { DAY, PROFILE_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { mapLimit } = require("../../core/async");
const { readCache, writeCache } = require("../../core/cache");
const { fetchWithTimeout } = require("../../core/httpClient");
const { fetchAshareMarketSnapshot } = require("../ashare/market");

const INDEX_DASHBOARD_CACHE = "index-dashboard-v3.json";
const INDEX_HISTORY_TTL = 30 * DAY;
const INDEX_HISTORY_START_YEAR = 2018;
const SP500_PE_SOURCE_URL = "https://www.multpl.com/s-p-500-pe-ratio/table/by-month";

const ASHARE_INDEX_DEFINITIONS = [
  {
    key: "sse-composite",
    name: "上证指数",
    code: "000001.SH",
    region: "cn",
    currency: "CNY",
    componentSource: "sse-market",
    note: "按上交所 A 股上市公司汇总，不含 B 股。"
  },
  { key: "sse50", name: "上证50", code: "000016.SH", region: "cn", currency: "CNY", type: 2 },
  { key: "csi300", name: "沪深300", code: "000300.SH", region: "cn", currency: "CNY", type: 1 },
  { key: "csi-a500", name: "中证A500", code: "000510.SH", region: "cn", currency: "CNY", type: 6 },
  { key: "csi500", name: "中证500", code: "000905.SH", region: "cn", currency: "CNY", type: 3 },
  { key: "csi1000", name: "中证1000", code: "000852.SH", region: "cn", currency: "CNY", type: 7 },
  {
    key: "chinext",
    name: "创业板指",
    code: "399006.SZ",
    region: "cn",
    currency: "CNY",
    board: "BK0638"
  },
  { key: "star50", name: "科创50", code: "000688.SH", region: "cn", currency: "CNY", type: 4 }
];

const US_INDEX_DEFINITIONS = [
  {
    key: "sp500",
    name: "标普500",
    code: "SPX",
    region: "us",
    currency: "USD",
    stockAnalysisIndex: "SP500",
    eastmoneySecid: "100.SPX",
    sourceUrl: "https://stockanalysis.com/list/sp-500-stocks/"
  },
  {
    key: "nasdaq100",
    name: "纳斯达克100",
    code: "NDX",
    region: "us",
    currency: "USD",
    stockAnalysisIndex: "NASDAQ100",
    eastmoneySecid: "100.NDX100",
    fallbackEastmoneySecid: "100.NDX",
    sourceUrl: "https://stockanalysis.com/list/nasdaq-100-stocks/"
  }
];

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function ratio(numerator, denominator) {
  const top = finiteNumber(numerator);
  const bottom = finiteNumber(denominator);
  return top != null && bottom != null && bottom > 0 ? top / bottom : null;
}

function sumFinite(rows, selector) {
  return rows.reduce((sum, row) => {
    const value = finiteNumber(selector(row));
    return value == null ? sum : sum + value;
  }, 0);
}

function metricsFromAshareQuote(quote = {}) {
  const marketCap = finiteNumber(quote.marketCap);
  const psTtm = finiteNumber(quote.psTtm);
  const peTtm = finiteNumber(quote.peTtm);
  return {
    ...quote,
    marketCap,
    revenue: marketCap != null && psTtm != null && psTtm > 0 ? marketCap / psTtm : null,
    netIncome: marketCap != null && peTtm != null && peTtm !== 0 ? marketCap / peTtm : null
  };
}

function quarterCalendarEnds(startYear = INDEX_HISTORY_START_YEAR, now = new Date()) {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const completedQuarter = Math.floor((currentMonth - 1) / 3);
  const output = [];
  for (let year = startYear; year <= currentYear; year += 1) {
    for (let quarter = 1; quarter <= 4; quarter += 1) {
      if (year === currentYear && quarter > completedQuarter) break;
      const month = quarter * 3;
      const date = new Date(Date.UTC(year, month, 0));
      output.push({
        period: `${year}Q${quarter}`,
        calendarDate: date.toISOString().slice(0, 10)
      });
    }
  }
  return output;
}

function latestRecordAtOrBefore(rows = [], targetDate, maxLagDays = Infinity, dateField = "date") {
  const target = Date.parse(targetDate);
  if (!Number.isFinite(target)) return null;
  let match = null;
  let matchTime = -Infinity;
  for (const row of rows) {
    const time = Date.parse(row?.[dateField]);
    if (!Number.isFinite(time) || time > target || time <= matchTime) continue;
    match = row;
    matchTime = time;
  }
  return match && target - matchTime <= maxLagDays * DAY ? match : null;
}

function aggregateIndexRows(definition, componentRows = [], options = {}) {
  const rows = componentRows.filter((row) => finiteNumber(row.marketCap) != null && finiteNumber(row.marketCap) > 0);
  const marketCap = sumFinite(rows, (row) => row.marketCap);
  const revenueRows = rows.filter((row) => finiteNumber(row.revenue) != null);
  const profitRows = rows.filter((row) => finiteNumber(row.netIncome) != null);
  const revenue = sumFinite(revenueRows, (row) => row.revenue);
  const netIncome = sumFinite(profitRows, (row) => row.netIncome);
  const revenueMarketCap = sumFinite(revenueRows, (row) => row.marketCap);
  const profitMarketCap = sumFinite(profitRows, (row) => row.marketCap);
  const topConstituents = [...rows]
    .sort((a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0))
    .slice(0, 8)
    .map((row) => ({
      symbol: row.symbol || "",
      name: row.name || row.symbol || "",
      marketCap: row.marketCap,
      revenue: row.revenue,
      netIncome: row.netIncome,
      marketCapShare: ratio(row.marketCap, marketCap)
    }));

  return {
    key: definition.key,
    name: definition.name,
    code: definition.code,
    region: definition.region,
    currency: definition.currency,
    status: rows.length ? "ok" : "unavailable",
    marketCap,
    revenue: revenueRows.length ? revenue : null,
    netIncome: profitRows.length ? netIncome : null,
    aggregatePe: netIncome > 0 ? marketCap / netIncome : null,
    aggregatePs: revenue > 0 ? marketCap / revenue : null,
    componentCount: Number(options.componentCount || componentRows.length),
    companyCount: rows.length,
    marketCapCoverage: ratio(rows.length, Number(options.componentCount || componentRows.length)),
    revenueCoverage: ratio(revenueMarketCap, marketCap),
    profitCoverage: ratio(profitMarketCap, marketCap),
    dataAsOf: options.dataAsOf || "",
    source: options.source || "",
    sourceUrl: options.sourceUrl || "",
    note: options.note || definition.note || "",
    topConstituents
  };
}

function unavailableIndex(definition, error) {
  return {
    key: definition.key,
    name: definition.name,
    code: definition.code,
    region: definition.region,
    currency: definition.currency,
    status: "unavailable",
    error: error?.message || String(error || "数据暂不可用"),
    componentCount: 0,
    companyCount: 0,
    topConstituents: []
  };
}

async function fetchEastmoneyIndexComponents(type, force = false) {
  const rows = await fetchEastmoneyPaged(
    "RPT_INDEX_TS_COMPONENT",
    {
      pageSize: "500",
      sortColumns: "SECURITY_CODE",
      sortTypes: "1",
      columns: "SECUCODE,SECURITY_CODE,TYPE,SECURITY_NAME_ABBR,WEIGHT",
      filter: `(TYPE=\"${type}\")`
    },
    force
  );
  return rows.map((row) => ({
    symbol: String(row.SECURITY_CODE || "").slice(0, 6),
    name: row.SECURITY_NAME_ABBR || ""
  })).filter((row) => row.symbol);
}

async function fetchEastmoneyBoardComponents(board, force = false) {
  const query = new URLSearchParams({
    pn: "1",
    pz: "500",
    po: "1",
    np: "1",
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    fltt: "2",
    invt: "2",
    fid: "f20",
    fs: `b:${board}`,
    fields: "f12,f14"
  });
  const payload = await cachedEastmoneyJson(
    `https://push2.eastmoney.com/api/qt/clist/get?${query.toString()}`,
    force,
    PROFILE_TTL
  );
  return (payload?.data?.diff || []).map((row) => ({
    symbol: String(row.f12 || "").slice(0, 6),
    name: row.f14 || ""
  })).filter((row) => row.symbol);
}

async function fetchAshareComponents(definition, force = false, snapshot = []) {
  if (definition.componentSource === "sse-market") {
    return snapshot
      .filter((quote) => String(quote.secucode || "").endsWith(".SH"))
      .map((quote) => ({ symbol: quote.symbol, name: quote.name }));
  }
  if (definition.type) return fetchEastmoneyIndexComponents(definition.type, force);
  return fetchEastmoneyBoardComponents(definition.board, force);
}

async function buildAshareIndices(force = false) {
  const snapshot = await fetchAshareMarketSnapshot(force);
  if (!snapshot.length) throw new Error("东方财富 A 股市场快照为空");
  const quoteMap = new Map(snapshot.map((quote) => [quote.symbol, metricsFromAshareQuote(quote)]));
  const dataAsOf = snapshot[0]?.tradeDate || "";

  const results = await Promise.allSettled(ASHARE_INDEX_DEFINITIONS.map(async (definition) => {
    const components = await fetchAshareComponents(definition, force, snapshot);
    const rows = components.map((component) => {
      const quote = quoteMap.get(component.symbol);
      return quote ? { ...quote, name: quote.name || component.name } : null;
    }).filter(Boolean);
    return aggregateIndexRows(definition, rows, {
      componentCount: components.length,
      dataAsOf,
      source: "东方财富成分股 + 最新交易日估值快照",
      sourceUrl: "https://data.eastmoney.com/other/index/",
      note: definition.note || "总营收、净利润由成分股总市值分别除以 PS_TTM、PE_TTM 后汇总。"
    });
  }));

  return results.map((result, index) => result.status === "fulfilled"
    ? result.value
    : unavailableIndex(ASHARE_INDEX_DEFINITIONS[index], result.reason));
}

async function fetchAshareTradingDates(force = false) {
  const rows = await fetchEastmoneyPaged(
    "RPT_VALUEMARKET",
    {
      pageSize: "500",
      sortColumns: "TRADE_DATE",
      sortTypes: "1",
      columns: "TRADE_DATE",
      filter: `(TRADE_MARKET_CODE="000300")(TRADE_DATE>='${INDEX_HISTORY_START_YEAR}-01-01')`
    },
    force
  );
  return [...new Set(rows.map((row) => String(row.TRADE_DATE || "").slice(0, 10)).filter(Boolean))].sort();
}

function resolveQuarterTradingDates(tradingDates = [], calendarEnds = quarterCalendarEnds()) {
  return calendarEnds.map((quarter) => {
    const date = [...tradingDates].reverse().find((item) => item <= quarter.calendarDate);
    return date ? { ...quarter, date } : null;
  }).filter(Boolean);
}

async function fetchHistoricalAshareSnapshot(date, force = false) {
  return fetchEastmoneyPaged(
    "RPT_VALUEANALYSIS_DET",
    {
      pageSize: "500",
      sortColumns: "SECURITY_CODE",
      sortTypes: "1",
      columns: "SECURITY_CODE,SECUCODE,SECURITY_NAME_ABBR,TOTAL_MARKET_CAP,PS_TTM,PE_TTM,TRADE_DATE",
      filter: `(TRADE_DATE='${date}')`
    },
    force
  );
}

function aggregateHistoryRows(rows = [], componentCount = rows.length) {
  const marketRows = rows.map((row) => metricsFromAshareQuote({
    symbol: row.SECURITY_CODE || row.symbol,
    name: row.SECURITY_NAME_ABBR || row.name,
    marketCap: row.TOTAL_MARKET_CAP ?? row.marketCap,
    psTtm: row.PS_TTM ?? row.psTtm,
    peTtm: row.PE_TTM ?? row.peTtm
  })).filter((row) => finiteNumber(row.marketCap) > 0);
  const marketCap = sumFinite(marketRows, (row) => row.marketCap);
  const revenueRows = marketRows.filter((row) => finiteNumber(row.revenue) != null);
  const revenue = sumFinite(revenueRows, (row) => row.revenue);
  const coveredMarketCap = sumFinite(revenueRows, (row) => row.marketCap);
  return {
    marketCap: marketCap || null,
    revenue: revenueRows.length ? revenue : null,
    aggregatePs: marketCap > 0 && revenue > 0 ? marketCap / revenue : null,
    companyCount: marketRows.length,
    revenueCompanyCount: revenueRows.length,
    componentCount,
    revenueCoverage: ratio(coveredMarketCap, marketCap)
  };
}

async function buildAshareIndexHistory(definition, force = false) {
  const [tradingDates, currentSnapshot] = await Promise.all([
    fetchAshareTradingDates(force),
    fetchAshareMarketSnapshot(force)
  ]);
  const quarters = resolveQuarterTradingDates(tradingDates);
  const usesPointInTimeMarket = definition.componentSource === "sse-market";
  const components = usesPointInTimeMarket
    ? []
    : await fetchAshareComponents(definition, force, currentSnapshot);
  const symbols = new Set(components.map((row) => row.symbol));
  const results = await mapLimit(quarters, 2, async (quarter) => {
    const snapshot = await fetchHistoricalAshareSnapshot(quarter.date, force);
    const rows = usesPointInTimeMarket
      ? snapshot.filter((row) => String(row.SECUCODE || "").endsWith(".SH"))
      : snapshot.filter((row) => symbols.has(String(row.SECURITY_CODE || "")));
    return {
      period: quarter.period,
      date: quarter.date,
      ...aggregateHistoryRows(rows, usesPointInTimeMarket ? rows.length : components.length)
    };
  });
  const history = results.filter((row) => row && !row.error && row.marketCap != null);
  return {
    key: definition.key,
    name: definition.name,
    code: definition.code,
    region: definition.region,
    currency: definition.currency,
    frequency: "quarterly",
    startPeriod: history[0]?.period || "",
    endPeriod: history.at(-1)?.period || "",
    compositionMode: usesPointInTimeMarket ? "point-in-time-market" : "current-basket",
    compositionLabel: usesPointInTimeMarket
      ? "当期上交所 A 股全市场"
      : `当前 ${components.length} 只成分股回溯`,
    source: "东方财富历史交易日个股总市值与 PS_TTM 快照",
    sourceUrl: "https://data.eastmoney.com/gzfx/",
    note: usesPointInTimeMarket
      ? "每个季度使用当期仍在上交所挂牌的 A 股，不含 B 股。"
      : "免费数据源未提供完整历史调样表；本序列用当前成分股回溯，适合观察当前篮子的历史变化，不等同于严格点时指数历史。",
    history
  };
}

async function fetchStockAnalysisRows(definition, force = false) {
  const cacheName = `stockanalysis-index-${definition.key}-v2.json`;
  if (!force) {
    const cached = await readCache(cacheName, PROFILE_TTL);
    if (cached) return cached;
  }
  const query = new URLSearchParams({
    type: "s",
    m: "marketCap",
    s: "desc",
    c: "no,s,n,marketCap,revenue,netIncome,peRatio",
    cn: "600",
    f: `inIndex-includes-${definition.stockAnalysisIndex}`
  });
  const headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
    Accept: "application/json, text/html",
    Referer: definition.sourceUrl
  };
  const [tableResponse, listResponse] = await Promise.all([
    fetchWithTimeout(
      `https://stockanalysis.com/_api/endpoints/screener/table?${query.toString()}`,
      { timeoutMs: 30000, headers }
    ),
    fetchWithTimeout(definition.sourceUrl, { timeoutMs: 30000, headers })
  ]);
  const [tablePayload, listHtml] = await Promise.all([tableResponse.json(), listResponse.text()]);
  const screenerRows = tablePayload?.data?.data;
  if (!Array.isArray(screenerRows) || !screenerRows.length) throw new Error(`${definition.name} 财务数据为空`);
  const activeSymbols = stockAnalysisActiveSymbols(listHtml);
  if (!activeSymbols.size) throw new Error(`${definition.name} 当前成分列表解析失败`);
  const rows = screenerRows.filter((row) => activeSymbols.has(String(row.s || "")));
  if (!rows.length) throw new Error(`${definition.name} 当前成分与财务数据未匹配`);
  const output = { rows, componentCount: activeSymbols.size };
  await writeCache(cacheName, output);
  return output;
}

function stockAnalysisActiveSymbols(html = "") {
  const marker = String(html).lastIndexOf("stockData:[");
  if (marker < 0) return new Set();
  const end = String(html).indexOf("],getListStats", marker);
  const source = String(html).slice(marker, end > marker ? end : marker + 250000);
  return new Set([...source.matchAll(/\bs:\"([^\"]+)\"/g)].map((match) => match[1]).filter(Boolean));
}

function dedupeUsEconomicIssuers(rows = []) {
  const byIssuer = new Map();
  for (const row of rows) {
    const key = String(row.n || row.s || "").trim().toLowerCase();
    if (!key) continue;
    const normalized = {
      symbol: row.s || "",
      name: row.n || row.s || "",
      marketCap: finiteNumber(row.marketCap),
      revenue: finiteNumber(row.revenue),
      netIncome: finiteNumber(row.netIncome)
    };
    const existing = byIssuer.get(key);
    if (!existing || Number(normalized.marketCap || 0) > Number(existing.marketCap || 0)) {
      byIssuer.set(key, normalized);
    }
  }
  return [...byIssuer.values()];
}

async function buildUsIndex(definition, force = false) {
  const active = await fetchStockAnalysisRows(definition, force);
  const rows = dedupeUsEconomicIssuers(active.rows);
  const index = aggregateIndexRows(definition, rows, {
    componentCount: active.componentCount,
    dataAsOf: new Date().toISOString(),
    source: "StockAnalysis 指数成分与 TTM 财务快照",
    sourceUrl: definition.sourceUrl,
    note: "同一经济实体的多股权类别按公司名去重，避免重复汇总市值与业绩。"
  });
  index.peLabel = "当前聚合 PE";
  if (definition.key === "sp500") {
    try {
      const latest = (await fetchMultplPePoints(force)).at(-1);
      if (latest?.pe != null) {
        index.aggregatePe = latest.pe;
        index.peLabel = "指数 TTM PE";
        index.peAsOf = latest.date;
        index.peSource = "Multpl S&P 500 PE Ratio";
        index.peSourceUrl = SP500_PE_SOURCE_URL;
      }
    } catch {
      index.note += " 标普500指数级 PE 暂不可用，当前 PE 回退为成分公司聚合口径。";
    }
  }
  return index;
}

async function buildUsIndices(force = false) {
  const results = await Promise.allSettled(US_INDEX_DEFINITIONS.map((definition) => buildUsIndex(definition, force)));
  return results.map((result, index) => result.status === "fulfilled"
    ? result.value
    : unavailableIndex(US_INDEX_DEFINITIONS[index], result.reason));
}

function htmlText(value = "") {
  return String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x2002;|&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function multplDateToIso(value = "") {
  const months = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
    Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12"
  };
  const match = String(value).trim().match(/^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})$/);
  if (!match || !months[match[1]]) return "";
  return `${match[3]}-${months[match[1]]}-${match[2].padStart(2, "0")}`;
}

function parseMultplPeHistory(html = "") {
  return [...String(html).matchAll(/<tr[^>]*>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<\/tr>/gi)]
    .map((match) => {
      const date = multplDateToIso(htmlText(match[1]));
      const valueText = htmlText(match[2]);
      const value = finiteNumber(valueText.match(/(-?[\d,.]+)\s*$/)?.[1]?.replace(/,/g, ""));
      return {
        date,
        pe: value,
        estimated: /title=["']Estimate["']|†/i.test(match[2])
      };
    })
    .filter((row) => row.date && row.pe != null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchMultplPePoints(force = false) {
  const sourceCache = "sp500-pe-multpl-v1.json";
  let points = !force ? await readCache(sourceCache, PROFILE_TTL) : null;
  if (Array.isArray(points) && points.length) return points;
  const response = await fetchWithTimeout(SP500_PE_SOURCE_URL, {
    timeoutMs: 30000,
    headers: {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      Accept: "text/html"
    }
  });
  points = parseMultplPeHistory(await response.text());
  if (!points.length) throw new Error("标普500历史 PE 解析失败");
  await writeCache(sourceCache, points);
  return points;
}

function quarterlyPeHistory(points = [], now = new Date()) {
  return quarterCalendarEnds(INDEX_HISTORY_START_YEAR, now).map((quarter) => {
    const point = latestRecordAtOrBefore(points, quarter.calendarDate, 100);
    return point ? {
      period: quarter.period,
      date: point.date,
      pe: point.pe,
      estimated: Boolean(point.estimated)
    } : null;
  }).filter(Boolean);
}

async function buildSp500PeHistory(force = false) {
  const points = await fetchMultplPePoints(force);
  const definition = US_INDEX_DEFINITIONS.find((item) => item.key === "sp500");
  const history = quarterlyPeHistory(points);
  return {
    key: definition.key,
    name: definition.name,
    code: definition.code,
    region: definition.region,
    currency: definition.currency,
    metricMode: "pe",
    frequency: "quarterly",
    startPeriod: history[0]?.period || "",
    endPeriod: history.at(-1)?.period || "",
    compositionMode: "index-level-pe",
    compositionLabel: "指数级 TTM PE（月度表取各季最后可用值）",
    source: "Multpl S&P 500 PE Ratio",
    sourceUrl: SP500_PE_SOURCE_URL,
    note: "美股不再逐家公司回溯。本序列为标普500 TTM PE；网站标注为 Estimate 的期间在表格中保留“估算”标记。",
    history
  };
}

function buildNasdaq100CurrentPeOnly(definition) {
  return {
    key: definition.key,
    name: definition.name,
    code: definition.code,
    region: definition.region,
    currency: definition.currency,
    metricMode: "current-pe-only",
    frequency: "current",
    startPeriod: "",
    endPeriod: "",
    compositionMode: "current-only",
    compositionLabel: "仅展示看板中的当前聚合 PE",
    source: "Nasdaq-100 官方指数页",
    sourceUrl: "https://indexes.nasdaq.com/Index/Overview/NDX",
    note: "未找到口径稳定、可自动更新的免费季度历史 PE 序列，因此不再逐家公司拼接历史；当前 PE 请以页面上方与横向比较表为准。",
    history: []
  };
}

function findIndexDefinition(key) {
  return [...US_INDEX_DEFINITIONS, ...ASHARE_INDEX_DEFINITIONS].find((definition) => definition.key === key) || null;
}

async function getIndexHistory(key, force = false) {
  const definition = findIndexDefinition(key);
  if (!definition) {
    const error = new Error("未知指数");
    error.code = "UNKNOWN_INDEX";
    throw error;
  }
  const cacheName = `index-history-${definition.key}-v5.json`;
  if (!force) {
    const cached = await readCache(cacheName, INDEX_HISTORY_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  const payload = definition.region === "cn"
    ? await buildAshareIndexHistory(definition, force)
    : definition.key === "sp500"
      ? await buildSp500PeHistory(force)
      : buildNasdaq100CurrentPeOnly(definition);
  const output = { ...payload, generatedAt: new Date().toISOString(), cache: "fresh" };
  await writeCache(cacheName, output);
  return output;
}

async function getIndexDashboard(force = false) {
  if (!force) {
    const cached = await readCache(INDEX_DASHBOARD_CACHE, PROFILE_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  const [usResult, ashareResult] = await Promise.allSettled([
    buildUsIndices(force),
    buildAshareIndices(force)
  ]);
  const indices = [
    ...(usResult.status === "fulfilled"
      ? usResult.value
      : US_INDEX_DEFINITIONS.map((definition) => unavailableIndex(definition, usResult.reason))),
    ...(ashareResult.status === "fulfilled"
      ? ashareResult.value
      : ASHARE_INDEX_DEFINITIONS.map((definition) => unavailableIndex(definition, ashareResult.reason)))
  ];
  const payload = {
    generatedAt: new Date().toISOString(),
    cache: "fresh",
    methodology: {
      marketCap: "成分公司最新总市值之和；不是指数自由流通调整市值。",
      revenue: "TTM 总营收之和。A 股由总市值 / PS_TTM 逐公司反推，美股使用成分公司 TTM 营收字段。",
      history: "A股历史主图按季度末展示；美股不再逐公司回溯。标普500改用指数级 TTM PE，纳指100在免费稳定历史序列缺失时只列当前聚合 PE。",
      netIncome: "TTM 净利润之和，包含数据源提供的亏损公司负值。",
      aggregatePe: "标普500使用 Multpl 指数级 TTM PE；其余指数为总市值 / TTM 总净利润，不是个股 PE 的算术平均。",
      aggregatePs: "总市值 / TTM 总营收。"
    },
    sources: [
      { name: "东方财富指数成分股", url: "https://data.eastmoney.com/other/index/" },
      { name: "东方财富历史估值快照", url: "https://data.eastmoney.com/gzfx/" },
      { name: "StockAnalysis S&P 500", url: "https://stockanalysis.com/list/sp-500-stocks/" },
      { name: "StockAnalysis Nasdaq 100", url: "https://stockanalysis.com/list/nasdaq-100-stocks/" },
      { name: "Multpl 标普500历史 PE", url: "https://www.multpl.com/s-p-500-pe-ratio/table/by-month" },
      { name: "Nasdaq-100 官方指数页", url: "https://indexes.nasdaq.com/Index/Overview/NDX" }
    ],
    indices
  };
  await writeCache(INDEX_DASHBOARD_CACHE, payload);
  return payload;
}

module.exports = {
  ASHARE_INDEX_DEFINITIONS,
  US_INDEX_DEFINITIONS,
  metricsFromAshareQuote,
  aggregateIndexRows,
  quarterCalendarEnds,
  latestRecordAtOrBefore,
  resolveQuarterTradingDates,
  aggregateHistoryRows,
  stockAnalysisActiveSymbols,
  parseMultplPeHistory,
  quarterlyPeHistory,
  dedupeUsEconomicIssuers,
  getIndexDashboard,
  getIndexHistory
};
