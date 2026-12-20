const { ashareDate } = require("../../core/date");
const { ashareMoney } = require("./format");
const { ashareStockUrl, ashareReportUrl } = require("./market");
const { asharePeriodLabel } = require("./reporting");
const { ashareCustomFindings, scoreAshareRow } = require("./rankingScoring");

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
      operatingMarginDelta: null,
      roe: Number.isFinite(Number(row.WEIGHTAVG_ROE)) ? Number(row.WEIGHTAVG_ROE) / 100 : null
    }
  };
}

module.exports = {
  ashareRowToRanking
};
