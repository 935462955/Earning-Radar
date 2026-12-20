const test = require("node:test");
const assert = require("node:assert/strict");

const {
  extractEarningsReleaseMetricsFromHtml,
  releaseExhibitUrlsFromIndex,
  parsedReleaseQuality
} = require("../src/features/us/earningsRelease");
const { scoreMetrics } = require("../src/features/ranking/scoring");

const ASML_FILING = {
  form: "6-K",
  filingDate: "2026-07-15",
  reportDate: "2026-06-28",
  accessionNumber: "0001628280-26-048235",
  primaryDocument: "form6-kquarterlyfilings.htm"
};

test("6-K release discovery falls back to the SEC filing directory", () => {
  const urls = releaseExhibitUrlsFromIndex(937966, ASML_FILING, {
    directory: {
      item: [
        { name: "form6-kquarterlyfilings.htm" },
        { name: "pressreleasefinancialresul.htm" },
        { name: "financialstatementsusgaa.htm" },
        { name: "presentationinvestorrela.htm" }
      ]
    }
  });
  assert.deepEqual(urls.map((url) => url.split("/").pop()), [
    "financialstatementsusgaa.htm",
    "pressreleasefinancialresul.htm"
  ]);
});

test("ASML-style euro financial statements select the current and prior quarter", () => {
  const html = `
    <html><body><div>
      Financial results for Q2 2026
      Three months ended Six months ended Jun 29, Jun 28, Jun 29, Jun 28,
      (Unaudited, €, in millions, except per share data) 2025 2026 2025 2026
      Total net sales 7,691.7 9,326.5 15,433.2 18,093.4
      Gross profit 4,129.5 5,035.4 8,309.2 9,680.4
      Income from operations 2,664.1 3,456.1 5,402.0 6,613.9
      Net income 2,290.3 2,917.6 4,645.3 5,674.3
      Diluted net income per ordinary share 5.90 7.58 11.90 14.73
    </div></body></html>`;
  const parsed = extractEarningsReleaseMetricsFromHtml(html, ASML_FILING);
  assert.equal(parsed.rawMetrics.revenue.current.val, 9_326_500_000);
  assert.equal(parsed.rawMetrics.revenue.prior.val, 7_691_700_000);
  assert.equal(parsed.rawMetrics.netIncome.current.val, 2_917_600_000);
  assert.equal(parsed.rawMetrics.netIncome.prior.val, 2_290_300_000);
  assert.equal(parsed.rawMetrics.epsDiluted.current.val, 7.58);
  assert.ok(Math.abs(parsed.rawMetrics.operatingMarginDelta - 0.0242073746) < 1e-9);

  const scored = scoreMetrics(parsed.rawMetrics);
  assert.equal(scored.score, 30);
  assert.deepEqual(scored.reasons, [
    "营收 同比>10%",
    "净利润 同比>25%",
    "经营利润率提升>2pct"
  ]);
  assert.ok(parsedReleaseQuality(parsed) > 10);
});

const BANK_FILING = {
  form: "8-K",
  filingDate: "2026-07-14",
  reportDate: "2026-06-30",
  accessionNumber: "bank-release",
  primaryDocument: "release.htm"
};

function bankReleaseHtml(rows, header = "2Q26 1Q26 2Q25") {
  return `<html><body><div>Second Quarter 2026 Earnings Results</div><table>
    <tr><th>($ in millions)</th><th>${header}</th></tr>${rows}
  </table></body></html>`;
}

test("Goldman Sachs latest release receives its real 46-point score", () => {
  const parsed = extractEarningsReleaseMetricsFromHtml(
    bankReleaseHtml(`
      <tr><td>Total net revenues</td><td>20,338</td><td>17,227</td><td>14,583</td><td>18</td><td>39</td></tr>
      <tr><td>Net earnings to common</td><td>6,399</td><td>5,403</td><td>3,473</td><td>18</td><td>84</td></tr>
    `),
    BANK_FILING
  );
  assert.equal(parsed.rawMetrics.revenue.current.val, 20_338_000_000);
  assert.equal(parsed.rawMetrics.revenue.prior.val, 14_583_000_000);
  assert.equal(parsed.rawMetrics.netIncome.current.val, 6_399_000_000);
  assert.equal(parsed.rawMetrics.netIncome.prior.val, 3_473_000_000);
  assert.deepEqual(scoreMetrics(parsed.rawMetrics), {
    score: 46,
    reasons: ["营收 同比>25%", "净利润 同比>50%"]
  });
});

test("bank release aliases keep consolidated values and comparable quarters", () => {
  const cases = [
    {
      rows: `<tr><td>Net revenue - reported</td><td>57,347</td><td>49,836</td><td>44,912</td></tr>
        <tr><td>Net income</td><td>21,155</td><td>16,494</td><td>14,987</td></tr>`,
      score: 36
    },
    {
      rows: `<tr><td>Total revenues, net of interest expense</td><td>24,766</td><td>24,633</td><td>21,668</td></tr>
        <tr><td>Citigroup’s net income (loss)</td><td>5,831</td><td>5,785</td><td>4,019</td></tr>`,
      score: 24
    },
    {
      rows: `<tr><td>Total revenue</td><td>22,622</td><td>21,446</td><td>20,822</td></tr>
        <tr><td>Wells Fargo net income</td><td>6,407</td><td>5,253</td><td>5,494</td></tr>`,
      score: 8
    }
  ];
  for (const item of cases) {
    const parsed = extractEarningsReleaseMetricsFromHtml(bankReleaseHtml(item.rows), BANK_FILING);
    assert.equal(scoreMetrics(parsed.rawMetrics).score, item.score);
  }
});

test("bank summary rows use their local quarter header instead of later change columns", () => {
  const parsed = extractEarningsReleaseMetricsFromHtml(
    `<html><body><div>Second Quarter 2026 Earnings Results</div><table>
      <tr><th>($ in millions)</th><th>2Q26</th><th>1Q26</th><th>2Q25</th><th>1Q26</th><th>2Q25</th></tr>
      <tr><th>$/bp</th><th>%</th><th>$/bp</th><th>%</th></tr>
      <tr><td>Total revenue</td><td>887</td><td>862</td><td>830</td><td>25</td><td>3</td><td>57</td><td>7</td></tr>
      <tr><td>Net income</td><td>274</td><td>266</td><td>244</td><td>8</td><td>3</td><td>30</td><td>12</td></tr>
    </table>
    <table>
      <tr><th>2Q26</th><th>1Q26</th><th>4Q25</th><th>3Q25</th><th>2Q25</th><th>1Q26</th><th>2Q25</th></tr>
    </table></body></html>`,
    BANK_FILING
  );
  assert.equal(parsed.rawMetrics.revenue.current.val, 887_000_000);
  assert.equal(parsed.rawMetrics.revenue.prior.val, 830_000_000);
  assert.ok(Math.abs(parsed.rawMetrics.revenue.growth.pct - 57 / 830) < 1e-12);
  assert.equal(parsed.rawMetrics.netIncome.current.val, 274_000_000);
  assert.equal(parsed.rawMetrics.netIncome.prior.val, 244_000_000);
  assert.ok(Math.abs(parsed.rawMetrics.netIncome.growth.pct - 30 / 244) < 1e-12);
});
