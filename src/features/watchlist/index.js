const path = require("node:path");
const fs = require("node:fs/promises");

const { DATA_DIR } = require("../../config/runtime");

const WATCHLIST_FILE = path.join(DATA_DIR, "watchlist.json");
const MAX_ITEMS = 1000;
let writeQueue = Promise.resolve();

function nowIso() {
  return new Date().toISOString();
}

function normalizeMarket(market) {
  return market === "cn" || market === "hk" ? market : "us";
}

function normalizeSymbol(symbol) {
  return String(symbol || "").trim().toUpperCase();
}

function watchlistKey(market, symbol) {
  return `${normalizeMarket(market)}:${normalizeSymbol(symbol)}`;
}

function normalizeItem(item = {}) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const market = normalizeMarket(item.market);
  const symbol = normalizeSymbol(item.symbol);
  if (!symbol) return null;
  return {
    ...item,
    key: watchlistKey(market, symbol),
    market,
    symbol,
    name: String(item.name || symbol).slice(0, 300),
    addedAt: item.addedAt || nowIso(),
    updatedAt: item.updatedAt || item.addedAt || nowIso()
  };
}

function itemTimestamp(item) {
  const timestamp = Date.parse(item?.updatedAt || item?.addedAt || "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function mergeWatchlistItems(...collections) {
  const byKey = new Map();
  for (const collection of collections) {
    for (const rawItem of Array.isArray(collection) ? collection : []) {
      const item = normalizeItem(rawItem);
      if (!item) continue;
      const existing = byKey.get(item.key);
      if (!existing || itemTimestamp(item) >= itemTimestamp(existing)) byKey.set(item.key, item);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => itemTimestamp(b) - itemTimestamp(a))
    .slice(0, MAX_ITEMS);
}

async function readWatchlistState(filePath = WATCHLIST_FILE) {
  try {
    const payload = JSON.parse(await fs.readFile(filePath, "utf8"));
    const items = Array.isArray(payload) ? payload : payload?.items;
    return { initialized: true, items: mergeWatchlistItems(items) };
  } catch (error) {
    if (error.code === "ENOENT") return { initialized: false, items: [] };
    throw error;
  }
}

async function readWatchlist(filePath = WATCHLIST_FILE) {
  return (await readWatchlistState(filePath)).items;
}

async function writeWatchlist(items, filePath = WATCHLIST_FILE) {
  const normalized = mergeWatchlistItems(items);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(
    temporaryPath,
    JSON.stringify({ version: 1, updatedAt: nowIso(), items: normalized }, null, 2),
    "utf8"
  );
  await fs.rename(temporaryPath, filePath);
  return normalized;
}

function withWriteLock(operation) {
  const run = writeQueue.then(operation, operation);
  writeQueue = run.catch(() => {});
  return run;
}

async function mergeStoredWatchlist(items, filePath = WATCHLIST_FILE) {
  return withWriteLock(async () => {
    const merged = mergeWatchlistItems(await readWatchlist(filePath), items);
    return writeWatchlist(merged, filePath);
  });
}

async function upsertStoredWatchlistItem(item, filePath = WATCHLIST_FILE) {
  const normalized = normalizeItem(item);
  if (!normalized) throw new Error("自选标的缺少有效的公司代码");
  return mergeStoredWatchlist([normalized], filePath);
}

async function removeStoredWatchlistItem(key, filePath = WATCHLIST_FILE) {
  const safeKey = String(key || "").trim();
  if (!safeKey) throw new Error("缺少要删除的自选标识");
  return withWriteLock(async () => {
    const items = (await readWatchlist(filePath)).filter((item) => item.key !== safeKey);
    return writeWatchlist(items, filePath);
  });
}

module.exports = {
  WATCHLIST_FILE,
  normalizeItem,
  mergeWatchlistItems,
  readWatchlistState,
  readWatchlist,
  writeWatchlist,
  mergeStoredWatchlist,
  upsertStoredWatchlistItem,
  removeStoredWatchlistItem
};
