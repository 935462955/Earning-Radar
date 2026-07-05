const { SEC_TTL } = require("../../config/serviceSettings");
const { cachedSecJson } = require("../../clients/sec");
const { margin, growth } = require("../ranking/scoring");
const { METRICS } = require("./metrics");

function frameUnit(unit) {
  return unit.replace("/", "-per-");
}

async function fetchFrameConcept(concept, unit, frame, force, diagnostics) {
  const url = `https://data.sec.gov/api/xbrl/frames/us-gaap/${concept}/${frameUnit(unit)}/${frame}.json`;
  try {
    const payload = await cachedSecJson(url, force, SEC_TTL);
    return (payload.data || []).map((fact) => ({ ...fact, concept, frame }));
  } catch (error) {
    if (diagnostics) {
      const target = String(error.message || "").startsWith("404")
        ? diagnostics.frameConceptUnavailable
        : diagnostics.frameFetchFailures;
      target.push({
        concept,
        unit,
        frame,
        url,
        error: error.message
      });
    }
    return [];
  }
}

async function fetchMetricFrameMap(metric, frame, force, diagnostics) {
  const map = new Map();
  for (const concept of metric.concepts) {
    const facts = await fetchFrameConcept(concept, metric.unit, frame, force, diagnostics);
    for (const fact of facts) {
      const cik = Number(fact.cik);
      if (!map.has(cik)) map.set(cik, fact);
    }
  }
  return map;
}

async function loadFrameMetrics(frameInfo, force, diagnostics) {
  const [
    revenueCurrent,
    revenuePrior,
    netIncomeCurrent,
    netIncomePrior,
    grossProfitCurrent,
    grossProfitPrior,
    operatingIncomeCurrent,
    operatingIncomePrior,
    operatingCashFlowCurrent,
    operatingCashFlowPrior
  ] = await Promise.all([
    fetchMetricFrameMap(METRICS.revenue, frameInfo.frame, force, diagnostics),
    fetchMetricFrameMap(METRICS.revenue, frameInfo.priorFrame, force, diagnostics),
    fetchMetricFrameMap(METRICS.netIncome, frameInfo.frame, force, diagnostics),
    fetchMetricFrameMap(METRICS.netIncome, frameInfo.priorFrame, force, diagnostics),
    fetchMetricFrameMap(METRICS.grossProfit, frameInfo.frame, force, diagnostics),
    fetchMetricFrameMap(METRICS.grossProfit, frameInfo.priorFrame, force, diagnostics),
    fetchMetricFrameMap(METRICS.operatingIncome, frameInfo.frame, force, diagnostics),
    fetchMetricFrameMap(METRICS.operatingIncome, frameInfo.priorFrame, force, diagnostics),
    fetchMetricFrameMap(METRICS.operatingCashFlow, frameInfo.frame, force, diagnostics),
    fetchMetricFrameMap(METRICS.operatingCashFlow, frameInfo.priorFrame, force, diagnostics)
  ]);

  return {
    revenue: { current: revenueCurrent, prior: revenuePrior },
    netIncome: { current: netIncomeCurrent, prior: netIncomePrior },
    grossProfit: { current: grossProfitCurrent, prior: grossProfitPrior },
    operatingIncome: { current: operatingIncomeCurrent, prior: operatingIncomePrior },
    operatingCashFlow: { current: operatingCashFlowCurrent, prior: operatingCashFlowPrior }
  };
}

function metricFromFrameMaps(frameMaps, key, cik) {
  const current = frameMaps[key].current.get(Number(cik)) || null;
  const prior = frameMaps[key].prior.get(Number(cik)) || null;
  return {
    concept: current?.concept || prior?.concept || "",
    current,
    prior,
    growth: growth(current, prior)
  };
}

function metricsFromFrames(frameMaps, cik) {
  const revenue = metricFromFrameMaps(frameMaps, "revenue", cik);
  const netIncome = metricFromFrameMaps(frameMaps, "netIncome", cik);
  const grossProfit = metricFromFrameMaps(frameMaps, "grossProfit", cik);
  const operatingIncome = metricFromFrameMaps(frameMaps, "operatingIncome", cik);
  const operatingCashFlow = metricFromFrameMaps(frameMaps, "operatingCashFlow", cik);
  const epsDiluted = { concept: "", current: null, prior: null, growth: { pct: null, turnaround: false } };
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
    epsDiluted,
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

function accessionsFromMetrics(metrics) {
  return [
    metrics.revenue.current?.accn,
    metrics.netIncome.current?.accn,
    metrics.grossProfit.current?.accn,
    metrics.operatingIncome.current?.accn
  ].filter(Boolean);
}

function latestMetricFact(metrics) {
  return [
    metrics.revenue.current,
    metrics.netIncome.current,
    metrics.grossProfit.current,
    metrics.operatingIncome.current,
    metrics.operatingCashFlow.current
  ]
    .filter(Boolean)
    .sort((a, b) => {
      const filedDiff = String(b.filed || "").localeCompare(String(a.filed || ""));
      if (filedDiff !== 0) return filedDiff;
      return String(b.end || "").localeCompare(String(a.end || ""));
    })[0] || null;
}

module.exports = {
  frameUnit,
  fetchFrameConcept,
  fetchMetricFrameMap,
  loadFrameMetrics,
  metricFromFrameMaps,
  metricsFromFrames,
  accessionsFromMetrics,
  latestMetricFact
};
