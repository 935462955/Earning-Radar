const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeAsharePerformanceForecasts,
  buildAshareForecastChartPoints
} = require("../src/features/financials/ashareForecasts");
const { buildFinancialLeaderValidation } = require("../src/features/financials/leaderValidation");
const { buildFinancialAnalysisContext } = require("../src/features/analysis/context");

function forecastRow(financeCode, overrides = {}) {
  return {
    SECURITY_CODE: "000001",
    NOTICE_DATE: "2026-07-12 00:00:00",
    REPORT_DATE: "2026-06-30 00:00:00",
    PREDICT_FINANCE_CODE: financeCode,
    PREDICT_FINANCE: financeCode === "004" ? "归属于上市公司股东的净利润" : "营业收入",
    PREDICT_AMT_LOWER: financeCode === "004" ? 300 : 1800,
    PREDICT_AMT_UPPER: financeCode === "004" ? 340 : 2000,
    ADD_AMP_LOWER: 50,
    ADD_AMP_UPPER: 70,
    PREDICT_TYPE: "预增",
    IS_LATEST: "T",
    ...overrides
  };
}

test("normalizes distinct revenue and attributable-profit forecast ranges", () => {
  const forecasts = normalizeAsharePerformanceForecasts([
    forecastRow("004"),
    forecastRow("006")
  ]);
  assert.equal(forecasts.length, 1);
  assert.equal(forecasts[0].periodLabel, "2026Q2预告");
  assert.equal(forecasts[0].metrics.netIncome.midpoint, 320);
  assert.equal(forecasts[0].metrics.revenue.midpoint, 1900);
});

test("converts cumulative H1 forecast ranges into a single-quarter chart point", () => {
  const forecasts = normalizeAsharePerformanceForecasts([
    forecastRow("004"),
    forecastRow("006")
  ]);
  const chartPoints = buildAshareForecastChartPoints(forecasts, [
    { year: 2026, quarter: 1, date: "2026-03-31", revenue: 800, netIncome: 100 }
  ]);
  assert.deepEqual(chartPoints, [
    {
      year: 2026,
      quarter: 2,
      date: "2026-06-30",
      periodLabel: "2026Q2预告",
      noticeDate: "2026-07-12",
      isPerformanceForecast: true,
      forecastRevenue: 1100,
      forecastRevenueLower: 1000,
      forecastRevenueUpper: 1200,
      forecastNetIncome: 220,
      forecastNetIncomeLower: 200,
      forecastNetIncomeUpper: 240
    }
  ]);
});

test("seven-check earnings evidence includes the latest unreported forecast", () => {
  const performanceForecasts = normalizeAsharePerformanceForecasts([forecastRow("004")]);
  const payload = {
    market: "cn",
    unitDivisor: 1,
    unitLabel: "元",
    quarterly: [
      { year: 2025, quarter: 1, date: "2025-03-31", revenue: 700, netIncome: 60, operatingCashFlow: 50 },
      { year: 2026, quarter: 1, date: "2026-03-31", revenue: 800, netIncome: 100, operatingCashFlow: 90 }
    ],
    performanceForecasts,
    shareholderTrend: []
  };
  const result = buildFinancialLeaderValidation(payload);
  const earnings = result.checks.find((item) => item.key === "earningsAcceleration");
  assert.equal(result.latestPeriod, "2026Q2预告");
  assert.ok(earnings.evidence.some((item) => item.includes("归母净利润预告") && item.includes("50.0%至70.0%")));
});

test("AI analysis context receives forecasts as estimates instead of actual periods", () => {
  const performanceForecasts = normalizeAsharePerformanceForecasts([forecastRow("004")]);
  const context = buildFinancialAnalysisContext({
    market: "cn",
    symbol: "000001",
    name: "测试公司",
    currency: "CNY",
    unitDivisor: 1,
    unitLabel: "元",
    metrics: [],
    quarterly: [{ year: 2026, quarter: 1, date: "2026-03-31", revenue: 800, netIncome: 100 }],
    annual: [],
    performanceForecasts,
    accuracyNotes: []
  });
  assert.equal(context.latestPeriod, "2026Q2预告");
  assert.equal(context.periods.length, 1);
  assert.equal(context.performanceForecasts[0].metrics.netIncome.lower, 300);
  assert.ok(context.requiredRules.some((rule) => rule.includes("不得把预告中点写成已实现业绩")));
});
