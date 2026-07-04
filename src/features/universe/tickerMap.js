const { DAY } = require("../../config/serviceSettings");
const { cachedSecJson } = require("../../clients/sec");
const { normalizeTicker } = require("../../core/symbols");

const COMPANY_QUERY_ALIASES = new Map([
  ["美光", "MU"],
  ["美光科技", "MU"],
  ["英伟达", "NVDA"],
  ["辉达", "NVDA"],
  ["苹果", "AAPL"],
  ["微软", "MSFT"],
  ["特斯拉", "TSLA"],
  ["谷歌", "GOOGL"],
  ["亚马逊", "AMZN"],
  ["脸书", "META"],
  ["Meta", "META"],
  ["博通", "AVGO"],
  ["超威", "AMD"],
  ["台积电", "TSM"]
]);

function normalizedSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sourceSet(...sources) {
  return [...new Set(sources.filter(Boolean))];
}

async function loadTickerMap(force = false) {
  const url = "https://www.sec.gov/files/company_tickers_exchange.json";
  const payload = await cachedSecJson(url, force, DAY);
  const map = new Map();
  for (const row of payload.data || []) {
    const [cik, name, ticker, exchange] = row;
    const normalizedTicker = normalizeTicker(ticker);
    map.set(normalizedTicker, { cik, name, ticker: normalizedTicker, exchange });
  }
  return map;
}

function resolveTickerQueries(tickerMap, queries = []) {
  const matches = new Map();
  const missing = [];
  const companies = [...tickerMap.values()];
  for (const query of queries) {
    const aliasTicker =
      COMPANY_QUERY_ALIASES.get(query.trim()) ||
      COMPANY_QUERY_ALIASES.get(normalizedSearchText(query));
    const normalizedTickerQuery = normalizeTicker(aliasTicker || query);
    const searchQuery = normalizedSearchText(query);
    const match =
      tickerMap.get(normalizedTickerQuery) ||
      companies.find((company) => normalizedSearchText(company.name) === searchQuery) ||
      companies.find((company) => normalizedSearchText(company.name).startsWith(searchQuery)) ||
      (searchQuery.length >= 3
        ? companies.find((company) => normalizedSearchText(company.name).includes(searchQuery))
        : null);
    if (!match) {
      missing.push({
        query,
        reason: "指定公司未在 SEC ticker/name 映射中匹配到"
      });
      continue;
    }
    const symbol = normalizeTicker(match.ticker);
    const existing = matches.get(symbol) || { ...match, ticker: symbol, queries: [] };
    existing.queries = sourceSet(...existing.queries, query);
    matches.set(symbol, existing);
  }
  return { matches: [...matches.values()], missing };
}

module.exports = {
  normalizedSearchText,
  loadTickerMap,
  resolveTickerQueries
};
