const {
  ashareForecastNetIncome,
  ashareForecastProfitGrowth,
  ashareForecastText
} = require("./forecastMetrics");

function ashareCustomFindings(row, quote = {}, options = {}, cashFlowMetric = {}) {
  const findings = [];
  if (options.includeCashFlow) {
    if (cashFlowMetric.turnaround) {
      findings.push({ label: "经营现金流扭亏", value: "turnaround" });
    } else if (
      Number.isFinite(cashFlowMetric.growthPct) &&
      cashFlowMetric.growthPct >= options.cashFlowThreshold
    ) {
      findings.push({
        label: "经营现金流增长",
        value: `同比 ${(cashFlowMetric.growthPct * 100).toFixed(1)}%`
      });
    }
  }
  const haystack = [
    row.SECURITY_NAME_ABBR,
    row.BOARD_NAME,
    row.PUBLISHNAME,
    quote.industry
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  for (const rule of options.customKeywordRules || []) {
    const matched = rule.terms.find((term) => haystack.includes(String(term).toLowerCase()));
    if (matched) {
      findings.push({ label: `自定义：${rule.label}`, value: `匹配 ${matched}` });
    }
  }
  return findings;
}

function scoreAshareRow(row, options = {}, cashFlowMetric = {}) {
  const state = { score: 0, reasons: [] };
  const revenueGrowth = Number(row.YSTZ);
  const profitGrowth = Number(row.SJLTZ);
  const profit = Number(row.PARENT_NETPROFIT);
  const roe = Number(row.WEIGHTAVG_ROE);
  const grossMargin = Number(row.XSMLL);
  const cashFlowPerShare = Number(row.MGJYXJJE);

  if (Number.isFinite(revenueGrowth)) {
    if (revenueGrowth >= 100) {
      state.score += 40;
      state.reasons.push("营收同比翻倍");
    } else if (revenueGrowth >= 50) {
      state.score += 32;
      state.reasons.push("营收同比>50%");
    } else if (revenueGrowth >= 25) {
      state.score += 22;
      state.reasons.push("营收同比>25%");
    } else if (revenueGrowth >= 10) {
      state.score += 10;
      state.reasons.push("营收同比>10%");
    }
  }
  if (Number.isFinite(profitGrowth)) {
    if (profitGrowth >= 100) {
      state.score += 32;
      state.reasons.push("归母净利同比翻倍");
    } else if (profitGrowth >= 50) {
      state.score += 24;
      state.reasons.push("归母净利同比>50%");
    } else if (profitGrowth >= 25) {
      state.score += 14;
      state.reasons.push("归母净利同比>25%");
    } else if (profitGrowth >= 10) {
      state.score += 8;
      state.reasons.push("归母净利同比>10%");
    }
  }
  if (Number.isFinite(profit) && profit > 0 && Number.isFinite(roe)) {
    if (roe >= 15) {
      state.score += 12;
      state.reasons.push("ROE>15%");
    } else if (roe >= 8) {
      state.score += 6;
      state.reasons.push("ROE>8%");
    }
  }
  if (Number.isFinite(grossMargin) && grossMargin >= 40) {
    state.score += 5;
    state.reasons.push("毛利率>40%");
  }
  if (options.includeCashFlow) {
    if (cashFlowMetric.turnaround) {
      state.score += 14;
      state.reasons.push("经营现金流扭亏");
    } else if (Number.isFinite(cashFlowMetric.growthPct)) {
      if (cashFlowMetric.growthPct >= Math.max(1, options.cashFlowThreshold * 3)) {
        state.score += 18;
        state.reasons.push("经营现金流同比翻倍");
      } else if (cashFlowMetric.growthPct >= options.cashFlowThreshold) {
        state.score += 12;
        state.reasons.push(`经营现金流同比>${options.cashFlowThresholdPct}%`);
      } else if (cashFlowMetric.growthPct >= 0.1) {
        state.score += 6;
        state.reasons.push("经营现金流同比>10%");
      }
    } else if (Number.isFinite(cashFlowPerShare) && cashFlowPerShare > 0) {
      state.score += 4;
      state.reasons.push("经营现金流/股为正");
    }
  }
  return state;
}

function scoreAshareForecastRow(row) {
  const state = { score: 0, reasons: [] };
  const profitGrowth = ashareForecastProfitGrowth(row);
  const profit = ashareForecastNetIncome(row);
  const forecastType = String(row.PREDICT_TYPE || "");
  const text = ashareForecastText(row);
  if (/扭亏/.test(`${forecastType} ${text}`) && Number.isFinite(profit) && profit > 0) {
    state.score += 32;
    state.reasons.push("业绩预告：归母净利扭亏");
  } else if (Number.isFinite(profitGrowth)) {
    if (profitGrowth >= 1000) {
      state.score += 42;
      state.reasons.push("业绩预告：归母净利同比暴增");
    } else if (profitGrowth >= 300) {
      state.score += 37;
      state.reasons.push("业绩预告：归母净利同比大幅翻倍");
    } else if (profitGrowth >= 100) {
      state.score += 32;
      state.reasons.push("业绩预告：归母净利同比翻倍");
    } else if (profitGrowth >= 50) {
      state.score += 24;
      state.reasons.push("业绩预告：归母净利同比>50%");
    } else if (profitGrowth >= 25) {
      state.score += 14;
      state.reasons.push("业绩预告：归母净利同比>25%");
    } else if (profitGrowth >= 10) {
      state.score += 8;
      state.reasons.push("业绩预告：归母净利同比>10%");
    }
  }
  if (Number.isFinite(profit) && profit > 0) {
    state.score += 4;
    state.reasons.push("业绩预告：预计归母净利为正");
  }
  return state;
}

module.exports = {
  ashareCustomFindings,
  scoreAshareRow,
  scoreAshareForecastRow
};
