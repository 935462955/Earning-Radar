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
const { ashareCustomFindings, scoreAshareForecastRow } = require("./rankingScoring");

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
      operatingMarginDelta: null,
      roe: null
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
  ashareForecastRowToRanking
};
