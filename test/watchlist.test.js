const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const {
  mergeWatchlistItems,
  readWatchlistState,
  readWatchlist,
  writeWatchlist,
  removeStoredWatchlistItem
} = require("../src/features/watchlist");

test("watchlist merge keeps the newest copy for each market and symbol", () => {
  const items = mergeWatchlistItems(
    [{ market: "cn", symbol: "688183", name: "旧名称", updatedAt: "2026-07-13T00:00:00.000Z" }],
    [{ market: "cn", symbol: "688183", name: "生益电子", updatedAt: "2026-07-14T00:00:00.000Z" }]
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].key, "cn:688183");
  assert.equal(items[0].name, "生益电子");
});

test("watchlist persists to and removes from a local JSON file", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "earnings-radar-watchlist-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, "watchlist.json");

  assert.deepEqual(await readWatchlistState(filePath), { initialized: false, items: [] });
  await writeWatchlist([{ market: "us", symbol: "nvda", name: "NVIDIA" }], filePath);
  assert.equal((await readWatchlist(filePath))[0].key, "us:NVDA");

  await removeStoredWatchlistItem("us:NVDA", filePath);
  assert.deepEqual(await readWatchlist(filePath), []);
  assert.equal((await readWatchlistState(filePath)).initialized, true);
});
