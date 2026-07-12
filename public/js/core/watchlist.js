const WATCHLIST_STORAGE_KEY = "earnings-radar-watchlist-v1";

function nowIso() {
  return new Date().toISOString();
}

export function normalizeWatchlistMarket(market) {
  return market === "cn" || market === "hk" ? market : "us";
}

export function normalizeWatchlistSymbol(symbol) {
  return String(symbol || "")
    .trim()
    .toUpperCase();
}

export function watchlistKey(market, symbol) {
  return `${normalizeWatchlistMarket(market)}:${normalizeWatchlistSymbol(symbol)}`;
}

function jsonClone(value) {
  if (value == null) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function normalizeItem(item = {}) {
  const market = normalizeWatchlistMarket(item.market);
  const symbol = normalizeWatchlistSymbol(item.symbol);
  if (!symbol) return null;
  return {
    ...item,
    key: watchlistKey(market, symbol),
    market,
    symbol,
    name: item.name || symbol,
    addedAt: item.addedAt || nowIso(),
    updatedAt: item.updatedAt || item.addedAt || nowIso()
  };
}

function parseStoredWatchlist() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(WATCHLIST_STORAGE_KEY) || "[]");
    const rawItems = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
    return rawItems.map(normalizeItem).filter(Boolean);
  } catch {
    return [];
  }
}

export function readWatchlist() {
  return parseStoredWatchlist().sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

function writeWatchlist(items) {
  window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent("watchlist-changed", { detail: { count: items.length } }));
}

export function isInWatchlist(market, symbol) {
  const key = watchlistKey(market, symbol);
  return readWatchlist().some((item) => item.key === key);
}

function mergeSources(existingSources = [], source = null) {
  const sources = [...existingSources];
  if (source) sources.unshift(source);
  const seen = new Set();
  return sources
    .filter((item) => item && (item.page || item.label))
    .filter((item) => {
      const key = `${item.page || ""}:${item.label || ""}:${item.path || ""}:${item.rank || ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

export function addWatchlistItem(item) {
  const normalized = normalizeItem(item);
  if (!normalized) return null;
  const items = readWatchlist();
  const existing = items.find((entry) => entry.key === normalized.key);
  const merged = {
    ...(existing || {}),
    ...normalized,
    addedAt: existing?.addedAt || normalized.addedAt || nowIso(),
    updatedAt: nowIso(),
    rowData: normalized.rowData || existing?.rowData || null,
    financialSnapshot: normalized.financialSnapshot || existing?.financialSnapshot || null,
    sources: mergeSources(existing?.sources, normalized.source)
  };
  const nextItems = [merged, ...items.filter((entry) => entry.key !== normalized.key)];
  writeWatchlist(nextItems);
  return merged;
}

export function removeWatchlistItem(key) {
  const before = readWatchlist();
  const next = before.filter((item) => item.key !== key);
  writeWatchlist(next);
  return next.length !== before.length;
}

export function createWatchlistItemFromRankingRow(row, market, rank = null) {
  if (!row?.symbol) return null;
  const safeMarket = normalizeWatchlistMarket(market);
  return {
    version: 1,
    market: safeMarket,
    symbol: row.symbol,
    name: row.name || row.symbol,
    highlight: Boolean(row.highlight),
    score: row.score ?? null,
    latestFilingDate: row.filing?.filingDate || "",
    latestReportDate: row.filing?.reportDate || "",
    sourceType: row.sourceType || "ranking",
    rowData: jsonClone({ ...row, market: safeMarket }),
    source: {
      page: "ranking",
      label: safeMarket === "cn" ? "A股榜单" : "美股榜单",
      rank,
      path: window.location.pathname,
      capturedAt: nowIso()
    }
  };
}

export function createWatchlistItemFromFinancialPayload(payload, financialSnapshot = null) {
  if (!payload?.symbol) return null;
  const market = normalizeWatchlistMarket(payload.market);
  return {
    version: 1,
    market,
    symbol: payload.symbol,
    name: payload.name || payload.symbol,
    latestFilingDate: financialSnapshot?.latestDate || "",
    financialSnapshot: jsonClone(financialSnapshot),
    source: {
      page: "financials",
      label: "财务分析页",
      path: window.location.pathname + window.location.search,
      capturedAt: nowIso()
    }
  };
}
