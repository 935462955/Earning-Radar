const {
  NET_INCOME_TURNAROUND_MIN_VALUE,
  NET_INCOME_TURNAROUND_MIN_MARGIN
} = require("../../config/serviceSettings");

function growth(current, prior) {
  if (!current || !prior || !Number.isFinite(current.val) || !Number.isFinite(prior.val)) {
    return { pct: null, turnaround: false };
  }
  if (prior.val > 0) return { pct: (current.val - prior.val) / Math.abs(prior.val), turnaround: false };
  if (prior.val <= 0 && current.val > 0) return { pct: null, turnaround: true };
  return { pct: null, turnaround: false };
}

function margin(numerator, denominator) {
  if (!numerator?.val || !denominator?.val) return null;
  if (Math.abs(denominator.val) < 1) return null;
  return numerator.val / denominator.val;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toLocaleString("en-US");
}

function addGrowthScore(scoreState, key, metric, thresholds) {
  const pct = metric.growth.pct;
  if (metric.growth.turnaround && !metric.growth.turnaroundSuppressed) {
    scoreState.score += thresholds.turnaround || 20;
    scoreState.reasons.push(`${key} 扭亏`);
    return;
  }
  if (!Number.isFinite(pct)) return;
  for (const [limit, points, label] of thresholds.steps) {
    if (pct >= limit) {
      scoreState.score += points;
      scoreState.reasons.push(`${key} ${label}`);
      return;
    }
  }
}

function suppressImmaterialNetIncomeTurnaround(metrics) {
  const netIncome = metrics.netIncome;
  if (!netIncome?.growth?.turnaround || netIncome.growth.turnaroundSuppressed) return;

  const currentNetIncome = Number(netIncome.current?.val);
  if (!Number.isFinite(currentNetIncome) || currentNetIncome <= 0) return;

  const currentRevenue = Number(metrics.revenue?.current?.val);
  const netMargin =
    Number.isFinite(currentRevenue) && Math.abs(currentRevenue) >= 1
      ? currentNetIncome / Math.abs(currentRevenue)
      : null;
  const hasMaterialValue = currentNetIncome >= NET_INCOME_TURNAROUND_MIN_VALUE;
  const hasMaterialMargin =
    Number.isFinite(netMargin) && netMargin >= NET_INCOME_TURNAROUND_MIN_MARGIN;

  if (!hasMaterialValue && !hasMaterialMargin) {
    netIncome.growth.turnaroundSuppressed = true;
    netIncome.growth.turnaroundReason = `归母净利润为正但金额低于 ${formatNumber(NET_INCOME_TURNAROUND_MIN_VALUE)}，且归母净利率低于 ${(
      NET_INCOME_TURNAROUND_MIN_MARGIN * 100
    ).toFixed(1)}%`;
  }
}

function scoreMetrics(metrics, options = {}) {
  suppressImmaterialNetIncomeTurnaround(metrics);
  const state = { score: 0, reasons: [] };
  addGrowthScore(state, "营收", metrics.revenue, {
    steps: [
      [1, 40, "同比翻倍"],
      [0.5, 32, "同比>50%"],
      [0.25, 22, "同比>25%"],
      [0.1, 10, "同比>10%"]
    ]
  });
  addGrowthScore(state, "归母净利", metrics.netIncome, {
    turnaround: 28,
    steps: [
      [1, 32, "同比翻倍"],
      [0.5, 24, "同比>50%"],
      [0.25, 14, "同比>25%"],
      [0.1, 8, "同比>10%"]
    ]
  });

  if (metrics.grossMarginDelta != null) {
    if (metrics.grossMarginDelta >= 0.05) {
      state.score += 10;
      state.reasons.push("毛利率提升>5pct");
    } else if (metrics.grossMarginDelta >= 0.02) {
      state.score += 5;
      state.reasons.push("毛利率提升>2pct");
    }
  }
  if (metrics.operatingMarginDelta != null) {
    if (metrics.operatingMarginDelta >= 0.05) {
      state.score += 12;
      state.reasons.push("经营利润率提升>5pct");
    } else if (metrics.operatingMarginDelta >= 0.02) {
      state.score += 6;
      state.reasons.push("经营利润率提升>2pct");
    }
  }
  if (options.includeCashFlow) {
    const threshold = options.cashFlowThreshold;
    const thresholdLabel = `${options.cashFlowThresholdPct}%`;
    addGrowthScore(state, "经营现金流", metrics.operatingCashFlow, {
      turnaround: 14,
      steps: [
        [Math.max(1, threshold * 3), 18, "同比翻倍"],
        [threshold, 12, `同比>${thresholdLabel}`],
        [0.1, 6, "同比>10%"]
      ]
    });
  }
  return state;
}

function customFindingsFromMetrics(metrics, options = {}) {
  const findings = [];
  if (options.includeCashFlow) {
    const cashFlow = metrics.operatingCashFlow;
    if (cashFlow?.growth?.turnaround) {
      findings.push({ label: "经营现金流扭亏", value: "turnaround" });
    } else if (
      Number.isFinite(cashFlow?.growth?.pct) &&
      cashFlow.growth.pct >= options.cashFlowThreshold
    ) {
      findings.push({
        label: "经营现金流增长",
        value: `同比 ${(cashFlow.growth.pct * 100).toFixed(1)}%`
      });
    }
  }
  return findings;
}

function metricPayload(metric) {
  return {
    concept: metric.concept,
    current: metric.current
      ? {
          value: metric.current.val,
          display: formatNumber(metric.current.val),
          start: metric.current.start,
          end: metric.current.end,
          frame: metric.current.frame || ""
        }
      : null,
    prior: metric.prior
      ? {
          value: metric.prior.val,
          display: formatNumber(metric.prior.val),
          start: metric.prior.start,
          end: metric.prior.end,
          frame: metric.prior.frame || ""
        }
      : null,
    growthPct: Number.isFinite(metric.growth.pct) ? metric.growth.pct : null,
    turnaround: metric.growth.turnaround && !metric.growth.turnaroundSuppressed,
    turnaroundSuppressed: Boolean(metric.growth.turnaroundSuppressed),
    turnaroundReason: metric.growth.turnaroundReason || ""
  };
}

module.exports = {
  growth,
  margin,
  formatNumber,
  addGrowthScore,
  suppressImmaterialNetIncomeTurnaround,
  scoreMetrics,
  customFindingsFromMetrics,
  metricPayload
};
