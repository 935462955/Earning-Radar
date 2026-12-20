const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SAME_DAY_PENDING_CACHE_TTL,
  buildTodayEarningsCoverage,
  rankingCacheIsFreshEnough
} = require("../src/features/ranking/todayCoverage");

test("today coverage distinguishes scheduled premarket names from filed earnings", () => {
  const calendar = [
    {
      symbol: "TSM",
      name: "Taiwan Semiconductor",
      calendarDates: ["2026-07-16"],
      calendarEvents: [{ date: "2026-07-16", time: "time-pre-market" }]
    },
    {
      symbol: "NFLX",
      name: "Netflix",
      calendarDates: ["2026-07-16"],
      calendarEvents: [{ date: "2026-07-16", time: "time-after-hours" }]
    }
  ];
  const coverage = buildTodayEarningsCoverage(
    calendar,
    { today: "2026-07-16" },
    [],
    { noPositiveScore: [] }
  );
  assert.equal(coverage.scheduled, 2);
  assert.equal(coverage.preMarket, 1);
  assert.equal(coverage.secReleased, 0);
  assert.equal(coverage.pendingPreMarket, 1);
  assert.equal(coverage.pendingItems[0].symbol, "TSM");

  const released = buildTodayEarningsCoverage(
    calendar,
    { today: "2026-07-16" },
    [{ symbol: "TSM", filing: { filingDate: "2026-07-16" } }],
    { noPositiveScore: [] }
  );
  assert.equal(released.preMarketReleased, 1);
  assert.equal(released.pendingPreMarket, 0);
});

test("pending same-day earnings shorten ranking cache reuse", () => {
  const now = Date.parse("2026-07-16T08:00:00Z");
  const fresh = {
    generatedAt: new Date(now - SAME_DAY_PENDING_CACHE_TTL + 1).toISOString(),
    todayEarningsCoverage: { pendingPreMarket: 1 }
  };
  const stale = {
    generatedAt: new Date(now - SAME_DAY_PENDING_CACHE_TTL - 1).toISOString(),
    todayEarningsCoverage: { pendingPreMarket: 1 }
  };
  assert.equal(rankingCacheIsFreshEnough(fresh, now), true);
  assert.equal(rankingCacheIsFreshEnough(stale, now), false);
});
