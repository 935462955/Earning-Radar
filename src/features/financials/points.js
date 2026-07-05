const { finiteOrNull } = require("../../core/number");
const { growth, margin } = require("../ranking/scoring");

function sortFinancialPoints(points = []) {
  return [...points]
    .filter((point) => point.year)
    .sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return (a.quarter || 0) - (b.quarter || 0);
    });
}

function financialPointLabel(point) {
  return point?.periodLabel || (point?.quarter ? `${point.year}Q${point.quarter}` : String(point?.year || point?.date || ""));
}

function metricFromFinancialPoints(points, key, concept = key) {
  const sorted = sortFinancialPoints(points).filter((point) => finiteOrNull(point[key]) != null);
  const currentPoint = sorted[sorted.length - 1] || null;
  const priorPoint =
    currentPoint?.quarter != null
      ? sorted.find((point) => point.year === currentPoint.year - 1 && point.quarter === currentPoint.quarter)
      : sorted[sorted.length - 2] || null;
  const current =
    currentPoint && finiteOrNull(currentPoint[key]) != null
      ? {
          val: Number(currentPoint[key]),
          start: "",
          end: currentPoint.date || "",
          frame: currentPoint.periodLabel || financialPointLabel(currentPoint)
        }
      : null;
  const prior =
    priorPoint && finiteOrNull(priorPoint[key]) != null
      ? {
          val: Number(priorPoint[key]),
          start: "",
          end: priorPoint.date || "",
          frame: priorPoint.periodLabel || financialPointLabel(priorPoint)
        }
      : null;
  return { concept, current, prior, growth: growth(current, prior) };
}

function emptyMetric(concept = "") {
  return { concept, current: null, prior: null, growth: { pct: null, turnaround: false } };
}

function rawMetricsFromFinancialPoints(points) {
  const revenue = metricFromFinancialPoints(points, "revenue", "revenue");
  const netIncome = metricFromFinancialPoints(points, "netIncome", "netIncome");
  const grossProfit = metricFromFinancialPoints(points, "grossProfit", "grossProfit");
  const operatingIncome = metricFromFinancialPoints(points, "operatingProfit", "operatingProfit");
  const operatingCashFlow = metricFromFinancialPoints(points, "operatingCashFlow", "operatingCashFlow");
  const grossMargin = margin(grossProfit.current, revenue.current);
  const grossMarginPrior = margin(grossProfit.prior, revenue.prior);
  const operatingMargin = margin(operatingIncome.current, revenue.current);
  const operatingMarginPrior = margin(operatingIncome.prior, revenue.prior);
  return {
    revenue,
    netIncome,
    grossProfit,
    operatingIncome,
    operatingCashFlow,
    epsDiluted: emptyMetric("epsDiluted"),
    grossMargin,
    grossMarginPrior,
    grossMarginDelta:
      grossMargin != null && grossMarginPrior != null ? grossMargin - grossMarginPrior : null,
    operatingMargin,
    operatingMarginPrior,
    operatingMarginDelta:
      operatingMargin != null && operatingMarginPrior != null
        ? operatingMargin - operatingMarginPrior
        : null
  };
}

function formatFinancialForAnalysis(value, financials, metric) {
  const number = finiteOrNull(value);
  if (number == null) return null;
  if (metric?.unit === "percent") return `${(number * 100).toFixed(2)}%`;
  return `${(number / (financials.unitDivisor || 1)).toFixed(2)}${financials.unitLabel || ""}`;
}

function financialChangeForAnalysis(current, prior, metric) {
  const currentValue = finiteOrNull(current);
  const priorValue = finiteOrNull(prior);
  if (currentValue == null || priorValue == null) return null;
  if (metric?.unit === "percent") {
    const changePctPoints = (currentValue - priorValue) * 100;
    return {
      mode: "percentage-point",
      value: Number(changePctPoints.toFixed(2)),
      display: `${changePctPoints >= 0 ? "+" : ""}${changePctPoints.toFixed(2)}pct`
    };
  }
  if (Math.abs(priorValue) < 1) return null;
  const change = (currentValue - priorValue) / Math.abs(priorValue);
  return {
    mode: "percent-change",
    value: Number(change.toFixed(4)),
    display: `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)}%`
  };
}

function valueObjectForAnalysis(point, key, financials, metricMap) {
  const metric = metricMap[key] || { key, unit: "money" };
  const value = finiteOrNull(point?.[key]);
  return {
    raw: value,
    display: formatFinancialForAnalysis(value, financials, metric)
  };
}

function metricSnapshotForAnalysis(points, key, financials, metricMap) {
  const metric = metricMap[key] || { key, label: key, unit: "money" };
  const latest = points[points.length - 1] || {};
  const prior = points[points.length - 2] || {};
  const priorYear = latest.quarter
    ? points.find((point) => point.year === latest.year - 1 && point.quarter === latest.quarter)
    : points[points.length - 2];
  return {
    key,
    label: metric.label,
    unit: metric.unit,
    latestPeriod: financialPointLabel(latest),
    latest: valueObjectForAnalysis(latest, key, financials, metricMap),
    quarterOverQuarter: financialChangeForAnalysis(latest[key], prior[key], metric),
    yearOverYear: financialChangeForAnalysis(latest[key], priorYear?.[key], metric)
  };
}

module.exports = {
  sortFinancialPoints,
  financialPointLabel,
  metricFromFinancialPoints,
  emptyMetric,
  rawMetricsFromFinancialPoints,
  formatFinancialForAnalysis,
  financialChangeForAnalysis,
  valueObjectForAnalysis,
  metricSnapshotForAnalysis
};
