const { fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { ashareDate } = require("../../core/date");
const { finiteOrNull } = require("../../core/number");

const FORECAST_METRIC_KEYS = {
  "004": "netIncome",
  "005": "adjustedNetIncome",
  "006": "revenue"
};

function averageRange(lower, upper, fallback = null) {
  const values = [finiteOrNull(lower), finiteOrNull(upper)].filter((value) => value != null);
  if (values.length) return values.reduce((sum, value) => sum + value, 0) / values.length;
  return finiteOrNull(fallback);
}

function forecastQuarter(reportDate) {
  const date = ashareDate(reportDate);
  if (date.endsWith("-03-31")) return 1;
  if (date.endsWith("-06-30")) return 2;
  if (date.endsWith("-09-30")) return 3;
  if (date.endsWith("-12-31")) return 4;
  return null;
}

function normalizeForecastMetric(row = {}) {
  const lower = finiteOrNull(row.PREDICT_AMT_LOWER);
  const upper = finiteOrNull(row.PREDICT_AMT_UPPER);
  const growthLower = finiteOrNull(row.ADD_AMP_LOWER);
  const growthUpper = finiteOrNull(row.ADD_AMP_UPPER);
  return {
    financeCode: String(row.PREDICT_FINANCE_CODE || ""),
    label: row.PREDICT_FINANCE || "",
    lower,
    upper,
    midpoint: averageRange(lower, upper, row.FORECAST_JZ),
    growthLower,
    growthUpper,
    growthMidpoint: averageRange(growthLower, growthUpper, row.INCREASE_JZ),
    priorYearSamePeriod: finiteOrNull(row.PREYEAR_SAME_PERIOD),
    content: row.PREDICT_CONTENT || ""
  };
}

function normalizeAsharePerformanceForecasts(rows = []) {
  const latestByPeriodAndMetric = new Map();
  for (const row of rows) {
    if (row?.IS_LATEST === "F") continue;
    const reportDate = ashareDate(row?.REPORT_DATE || row?.REPORTDATE);
    const metricKey = FORECAST_METRIC_KEYS[String(row?.PREDICT_FINANCE_CODE || "")];
    if (!reportDate || !metricKey) continue;
    const noticeDate = ashareDate(row.NOTICE_DATE);
    const key = `${reportDate}:${metricKey}`;
    const existing = latestByPeriodAndMetric.get(key);
    if (!existing || noticeDate >= ashareDate(existing.NOTICE_DATE)) latestByPeriodAndMetric.set(key, row);
  }

  const byPeriod = new Map();
  for (const [key, row] of latestByPeriodAndMetric) {
    const [reportDate, metricKey] = key.split(":");
    const year = Number(reportDate.slice(0, 4));
    const quarter = forecastQuarter(reportDate);
    if (!year || !quarter) continue;
    const existing = byPeriod.get(reportDate) || {
      year,
      quarter,
      reportDate,
      periodLabel: `${year}Q${quarter}预告`,
      noticeDate: "",
      type: "",
      reason: "",
      source: "东方财富 RPT_PUBLIC_OP_NEWPREDICT",
      metrics: {}
    };
    const noticeDate = ashareDate(row.NOTICE_DATE);
    existing.noticeDate = [existing.noticeDate, noticeDate].sort().pop() || "";
    if (!existing.type || metricKey === "netIncome") existing.type = row.PREDICT_TYPE || existing.type;
    if (!existing.reason || metricKey === "netIncome") existing.reason = row.CHANGE_REASON_EXPLAIN || existing.reason;
    existing.metrics[metricKey] = normalizeForecastMetric(row);
    byPeriod.set(reportDate, existing);
  }
  return [...byPeriod.values()].sort((a, b) => a.reportDate.localeCompare(b.reportDate));
}

function priorActualTotal(points = [], forecast, key) {
  if (forecast.quarter === 1) return 0;
  const priorPoints = points
    .filter((point) => point.year === forecast.year && Number(point.quarter) < forecast.quarter)
    .sort((a, b) => Number(a.quarter) - Number(b.quarter));
  if (priorPoints.length !== forecast.quarter - 1) return null;
  const values = priorPoints.map((point) => finiteOrNull(point?.[key]));
  if (values.some((value) => value == null)) return null;
  return values.reduce((sum, value) => sum + value, 0);
}

function singleQuarterForecastMetric(metric, priorTotal) {
  if (!metric || priorTotal == null) return null;
  const subtract = finiteOrNull(priorTotal);
  return {
    ...metric,
    lower: metric.lower == null ? null : metric.lower - subtract,
    upper: metric.upper == null ? null : metric.upper - subtract,
    midpoint: metric.midpoint == null ? null : metric.midpoint - subtract,
    cumulativeLower: metric.lower,
    cumulativeUpper: metric.upper,
    cumulativeMidpoint: metric.midpoint
  };
}

function buildAshareForecastChartPoints(forecasts = [], quarterlyPoints = []) {
  const actualPeriods = new Set(quarterlyPoints.map((point) => `${point.year}Q${point.quarter}`));
  const latestActualDate = quarterlyPoints
    .map((point) => String(point.date || ""))
    .sort()
    .pop() || "";
  return forecasts
    .filter((forecast) => forecast.reportDate > latestActualDate && !actualPeriods.has(`${forecast.year}Q${forecast.quarter}`))
    .map((forecast) => {
      const revenue = singleQuarterForecastMetric(
        forecast.metrics.revenue,
        priorActualTotal(quarterlyPoints, forecast, "revenue")
      );
      const netIncome = singleQuarterForecastMetric(
        forecast.metrics.netIncome,
        priorActualTotal(quarterlyPoints, forecast, "netIncome")
      );
      return {
        year: forecast.year,
        quarter: forecast.quarter,
        date: forecast.reportDate,
        periodLabel: forecast.periodLabel,
        noticeDate: forecast.noticeDate,
        isPerformanceForecast: true,
        forecastRevenue: revenue?.midpoint ?? null,
        forecastRevenueLower: revenue?.lower ?? null,
        forecastRevenueUpper: revenue?.upper ?? null,
        forecastNetIncome: netIncome?.midpoint ?? null,
        forecastNetIncomeLower: netIncome?.lower ?? null,
        forecastNetIncomeUpper: netIncome?.upper ?? null
      };
    })
    .filter((point) => point.forecastRevenue != null || point.forecastNetIncome != null);
}

async function fetchAsharePerformanceForecasts(code, force = false) {
  const rows = await fetchEastmoneyPaged(
    "RPT_PUBLIC_OP_NEWPREDICT",
    {
      pageSize: "100",
      sortColumns: "REPORT_DATE,NOTICE_DATE",
      sortTypes: "-1,-1",
      filter: `(SECURITY_CODE="${code}")`
    },
    force
  );
  return normalizeAsharePerformanceForecasts(rows);
}

module.exports = {
  normalizeAsharePerformanceForecasts,
  buildAshareForecastChartPoints,
  fetchAsharePerformanceForecasts
};
