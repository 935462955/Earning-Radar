const test = require("node:test");
const assert = require("node:assert/strict");

const {
  metricsFromAshareQuote,
  aggregateIndexRows,
  quarterCalendarEnds,
  resolveQuarterTradingDates,
  aggregateHistoryRows,
  stockAnalysisActiveSymbols,
  parseMultplPeHistory,
  quarterlyPeHistory,
  dedupeUsEconomicIssuers
} = require("../src/features/indices/service");

test("derives A-share TTM revenue and net income from same-day valuation fields", () => {
  const row = metricsFromAshareQuote({ marketCap: 1000, psTtm: 2, peTtm: -10 });
  assert.equal(row.revenue, 500);
  assert.equal(row.netIncome, -100);
});

test("calculates aggregate PE from total market cap and total net income including losses", () => {
  const index = aggregateIndexRows(
    { key: "demo", name: "示例指数", code: "DEMO", region: "cn", currency: "CNY" },
    [
      { symbol: "1", name: "盈利公司", marketCap: 800, revenue: 400, netIncome: 80 },
      { symbol: "2", name: "亏损公司", marketCap: 200, revenue: 100, netIncome: -20 }
    ]
  );
  assert.equal(index.marketCap, 1000);
  assert.equal(index.revenue, 500);
  assert.equal(index.netIncome, 60);
  assert.equal(index.aggregatePe, 1000 / 60);
  assert.equal(index.aggregatePs, 2);
  assert.equal(index.profitCoverage, 1);
});

test("deduplicates multiple share classes by economic issuer", () => {
  const rows = dedupeUsEconomicIssuers([
    { s: "GOOG", n: "Alphabet Inc.", marketCap: 900, revenue: 100, netIncome: 20 },
    { s: "GOOGL", n: "Alphabet Inc.", marketCap: 1000, revenue: 100, netIncome: 20 },
    { s: "MSFT", n: "Microsoft Corporation", marketCap: 800, revenue: 80, netIncome: 10 }
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.name === "Alphabet Inc.").marketCap, 1000);
});

test("reads only the current StockAnalysis list snapshot before financial enrichment", () => {
  const html = 'older stockData:[{s:"OLD"}],getListStats middle stockData:[{s:"GOOG"},{s:"GOOGL"}],getListStats:{total:2}';
  assert.deepEqual([...stockAnalysisActiveSymbols(html)], ["GOOG", "GOOGL"]);
});

test("builds only completed calendar quarters and resolves each to the latest trading date", () => {
  const quarters = quarterCalendarEnds(2025, new Date("2026-07-20T00:00:00Z"));
  assert.equal(quarters.at(-1).period, "2026Q2");
  const resolved = resolveQuarterTradingDates(
    ["2025-03-28", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"],
    quarters
  );
  assert.equal(resolved[0].date, "2025-03-28");
  assert.equal(resolved.at(-1).date, "2026-06-30");
});

test("aggregates historical market cap and derives TTM revenue from historical PS", () => {
  const point = aggregateHistoryRows([
    { SECURITY_CODE: "1", TOTAL_MARKET_CAP: 800, PS_TTM: 2 },
    { SECURITY_CODE: "2", TOTAL_MARKET_CAP: 200, PS_TTM: 4 }
  ], 2);
  assert.equal(point.marketCap, 1000);
  assert.equal(point.revenue, 450);
  assert.equal(point.aggregatePs, 1000 / 450);
  assert.equal(point.revenueCoverage, 1);
});

test("parses Multpl monthly S&P 500 PE rows and preserves estimate flags", () => {
  const html = `<table id="datatable">
    <tr class="odd"><td>Jul 17, 2026</td><td><abbr title="Estimate">†</abbr>32.08</td></tr>
    <tr class="even"><td>Jun 1, 2026</td><td>&#x2002;31.93</td></tr>
  </table>`;
  assert.deepEqual(parseMultplPeHistory(html), [
    { date: "2026-06-01", pe: 31.93, estimated: false },
    { date: "2026-07-17", pe: 32.08, estimated: true }
  ]);
});

test("samples the latest available index-level PE inside each completed quarter", () => {
  const rows = quarterlyPeHistory([
    { date: "2025-01-01", pe: 25, estimated: false },
    { date: "2025-03-01", pe: 27, estimated: false },
    { date: "2025-04-01", pe: 26, estimated: false },
    { date: "2025-06-01", pe: 28, estimated: true }
  ], new Date("2025-07-20T00:00:00Z"));
  assert.deepEqual(rows.slice(-2), [
    { period: "2025Q1", date: "2025-03-01", pe: 27, estimated: false },
    { period: "2025Q2", date: "2025-06-01", pe: 28, estimated: true }
  ]);
});
