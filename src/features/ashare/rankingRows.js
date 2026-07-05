const { ashareDate } = require("../../core/date");
const { ashareMoney } = require("./format");
const {
  ashareForecastNetIncome,
  ashareForecastProfitGrowth,
  ashareForecastRangeDisplay,
  ashareForecastGrowthDisplay,
  ashareForecastText
} = require("./forecastMetrics");
const { ashareStockUrl, ashareReportUrl } = require("./market");
const {
  asharePeriodLabel,
  ashareForecastNoticeDate,
  ashareDisclosureTiming,
  ashareForecastReportDate
} = require("./reporting");
const { findSignals, uniqueSignals } = require("../ranking/signals");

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

function ashareRowToRanking(row, quote = {}, options = {}, cashFlowMetric = {}, meta = {}, netIncomeQoq = {}) {
  const secucode = row.SECUCODE || `${row.SECURITY_CODE}.SZ`;
  const metricScore = scoreAshareRow(row, options, cashFlowMetric);
  const signals = [];
  const customFindings = ashareCustomFindings(row, quote, options, cashFlowMetric);
  const revenueGrowth = Number(row.YSTZ);
  const profitGrowth = Number(row.SJLTZ);
  if (Number.isFinite(revenueGrowth) && revenueGrowth >= 50) {
    signals.push({
      label: "营收高增长",
      score: 8,
      hits: [
        {
          form: row.DATATYPE || asharePeriodLabel(row.REPORTDATE),
          filingDate: ashareDate(row.NOTICE_DATE),
          context: `营收同比 ${revenueGrowth.toFixed(1)}%`,
          url: ashareReportUrl(secucode)
        }
      ]
    });
  }
  if (Number.isFinite(profitGrowth) && profitGrowth >= 50) {
    signals.push({
      label: "净利高增长",
      score: 8,
      hits: [
        {
          form: row.DATATYPE || asharePeriodLabel(row.REPORTDATE),
          filingDate: ashareDate(row.NOTICE_DATE),
          context: `归母净利同比 ${profitGrowth.toFixed(1)}%`,
          url: ashareReportUrl(secucode)
        }
      ]
    });
  }
  const score = Math.min(100, metricScore.score + Math.min(16, signals.reduce((sum, item) => sum + item.score, 0)));
  return {
    symbol: row.SECURITY_CODE,
    name: row.SECURITY_NAME_ABBR || quote.name || row.SECURITY_CODE,
    exchange: row.TRADE_MARKET || "",
    score,
    highlight: score >= 70 || signals.length >= 2,
    forced: meta.forced || false,
    manualQueries: meta.manualQueries || [],
    reasons:
      metricScore.reasons.length || !meta.forced
        ? metricScore.reasons
        : ["指定分析：未触发亮眼条件"],
    signals,
    customFindings,
    filing: {
      form: row.DATATYPE || asharePeriodLabel(row.REPORTDATE),
      filingDate: ashareDate(row.NOTICE_DATE),
      reportDate: ashareDate(row.REPORTDATE),
      accessionNumber: secucode,
      primaryDocument: "",
      url: ashareReportUrl(secucode)
    },
    stockUrl: ashareStockUrl(secucode),
    metrics: {
      revenue: {
        growthPct: Number.isFinite(Number(row.YSTZ)) ? Number(row.YSTZ) / 100 : null,
        turnaround: false,
        current: { display: ashareMoney(row.TOTAL_OPERATE_INCOME), value: row.TOTAL_OPERATE_INCOME }
      },
      netIncome: {
        growthPct: Number.isFinite(Number(row.SJLTZ)) ? Number(row.SJLTZ) / 100 : null,
        qoqPct: Number.isFinite(netIncomeQoq.growthPct) ? netIncomeQoq.growthPct : null,
        qoqTurnaround: netIncomeQoq.turnaround || false,
        qoqSource: netIncomeQoq.source || "",
        turnaround: false,
        current: { display: ashareMoney(row.PARENT_NETPROFIT), value: row.PARENT_NETPROFIT }
      },
      epsDiluted: { growthPct: null, turnaround: false, current: { display: row.BASIC_EPS ?? "" } },
      operatingCashFlow: {
        growthPct: Number.isFinite(cashFlowMetric.growthPct) ? cashFlowMetric.growthPct : null,
        turnaround: cashFlowMetric.turnaround || false,
        current: { display: cashFlowMetric.currentDisplay || (row.MGJYXJJE ?? ""), value: cashFlowMetric.current ?? null },
        prior: { display: cashFlowMetric.priorDisplay || "", value: cashFlowMetric.prior ?? null }
      },
      grossMargin: Number.isFinite(Number(row.XSMLL)) ? Number(row.XSMLL) / 100 : null,
      grossMarginDelta: null,
      operatingMargin: null,
      operatingMarginDelta: null
    }
  };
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

function ashareForecastRowToRanking(row, quote = {}, options = {}, notice = null, meta = {}, netIncomeQoq = {}) {
  const secucode = row.SECUCODE || `${row.SECURITY_CODE}.SZ`;
  const filingDate = notice?.displayDate || ashareForecastNoticeDate(row);
  const disclosureTiming = ashareDisclosureTiming(notice?.displayTime || "");
  const reportDate = ashareForecastReportDate(row);
  const form = `${asharePeriodLabel(reportDate)}业绩预告`;
  const url = notice?.pdfUrl || notice?.noticePageUrl || ashareReportUrl(secucode);
  const metricScore = scoreAshareForecastRow(row);
  const profitGrowth = ashareForecastProfitGrowth(row);
  const profit = ashareForecastNetIncome(row);
  const signals = [];
  if (Number.isFinite(profitGrowth) && profitGrowth >= 50) {
    signals.push({
      label: "预告净利高增长",
      score: 8,
      hits: [
        {
          form,
          filingDate,
          context: `预告归母净利同比 ${ashareForecastGrowthDisplay(row)}`,
          url
        }
      ]
    });
  }
  const textSignals = findSignals(
    ashareForecastText(row),
    {
      form,
      filingDate,
      url
    },
    options.customKeywordRules || []
  );
  signals.push(...textSignals);
  const customFindings = ashareCustomFindings(row, quote, options, {});
  const score = Math.min(100, metricScore.score + Math.min(30, signals.reduce((sum, item) => sum + item.score, 0)));
  return {
    symbol: row.SECURITY_CODE,
    name: row.SECURITY_NAME_ABBR || quote.name || row.SECURITY_CODE,
    exchange: row.TRADE_MARKET || "",
    score,
    highlight: score >= 70 || signals.length >= 2,
    forced: meta.forced || false,
    manualQueries: meta.manualQueries || [],
    sourceType: "forecast",
    reasons:
      metricScore.reasons.length || !meta.forced
        ? metricScore.reasons
        : ["指定分析：业绩预告未触发亮眼条件"],
    signals: uniqueSignals(signals),
    customFindings,
    filing: {
      form,
      filingDate,
      reportDate,
      accessionNumber: secucode,
      primaryDocument: notice?.title || `${row.SECURITY_NAME_ABBR || row.SECURITY_CODE}业绩预告`,
      url,
      noticePageUrl: notice?.noticePageUrl || "",
      sourceType: "forecast",
      actualPublishTime: notice?.displayTime || "",
      disclosureTiming
    },
    stockUrl: ashareStockUrl(secucode),
    metrics: {
      revenue: {
        growthPct: null,
        turnaround: false,
        current: { display: "预告未披露", value: null }
      },
      netIncome: {
        growthPct: Number.isFinite(profitGrowth) ? profitGrowth / 100 : null,
        qoqPct: Number.isFinite(netIncomeQoq.growthPct) ? netIncomeQoq.growthPct : null,
        qoqTurnaround: netIncomeQoq.turnaround || false,
        qoqSource: netIncomeQoq.source || "",
        turnaround: /扭亏/.test(String(row.PREDICT_TYPE || row.PREDICT_CONTENT || "")),
        current: { display: ashareForecastRangeDisplay(row), value: profit }
      },
      epsDiluted: { growthPct: null, turnaround: false, current: { display: "" } },
      operatingCashFlow: {
        growthPct: null,
        turnaround: false,
        current: { display: "预告未披露", value: null },
        prior: { display: "", value: null }
      },
      grossMargin: null,
      grossMarginDelta: null,
      operatingMargin: null,
      operatingMarginDelta: null
    },
    forecast: {
      type: row.PREDICT_TYPE || "",
      finance: row.PREDICT_FINANCE || "",
      profitRange: ashareForecastRangeDisplay(row),
      profitGrowthRange: ashareForecastGrowthDisplay(row),
      content: row.PREDICT_CONTENT || "",
      reason: row.CHANGE_REASON_EXPLAIN || ""
    }
  };
}

module.exports = {
  ashareCustomFindings,
  scoreAshareRow,
  ashareRowToRanking,
  scoreAshareForecastRow,
  ashareForecastRowToRanking
};
