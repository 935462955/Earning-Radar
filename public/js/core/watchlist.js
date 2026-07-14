const WATCHLIST_STORAGE_KEY = "earnings-radar-watchlist-v1";
const WATCHLIST_ENDPOINT = "/api/watchlist";
let watchlistItems = parseStoredWatchlist();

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
  return [...watchlistItems].sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

function writeWatchlist(items) {
  watchlistItems = items.map(normalizeItem).filter(Boolean);
  try {
    window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlistItems));
  } catch (error) {
    console.warn("浏览器自选备份写入失败，服务端本地文件仍会保存：", error);
  }
  window.dispatchEvent(new CustomEvent("watchlist-changed", { detail: { count: watchlistItems.length } }));
}

async function requestWatchlist(url = WATCHLIST_ENDPOINT, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(5000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(payload?.error || "自选本地文件保存失败");
  writeWatchlist(Array.isArray(payload.items) ? payload.items : []);
  return { ...payload, items: readWatchlist() };
}

export async function loadWatchlist() {
  const browserItems = readWatchlist();
  try {
    const server = await requestWatchlist();
    if (server.initialized || !browserItems.length) return server.items;
    const migrated = await requestWatchlist(WATCHLIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: browserItems })
    });
    return migrated.items;
  } catch (error) {
    writeWatchlist(browserItems);
    console.warn("自选后端同步失败，继续使用浏览器存储：", error);
    return readWatchlist();
  }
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

export async function addWatchlistItem(item) {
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
  try {
    await requestWatchlist(WATCHLIST_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item: merged })
    });
  } catch (error) {
    writeWatchlist(items);
    throw error;
  }
  return readWatchlist().find((entry) => entry.key === merged.key) || merged;
}

export async function removeWatchlistItem(key) {
  const before = readWatchlist();
  const next = before.filter((item) => item.key !== key);
  if (next.length === before.length) return false;
  writeWatchlist(next);
  try {
    await requestWatchlist(`${WATCHLIST_ENDPOINT}?key=${encodeURIComponent(key)}`, {
      method: "DELETE"
    });
    return true;
  } catch (error) {
    writeWatchlist(before);
    throw error;
  }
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
      label: safeMarket === "cn" ? "A股榜单" : safeMarket === "hk" ? "港股榜单" : "美股榜单",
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
