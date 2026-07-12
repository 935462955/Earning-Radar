const { RANKING_TTL } = require("../../config/serviceSettings");
const { readCache, writeCache } = require("../../core/cache");
const { mapLimit } = require("../../core/async");
const { emitProgress } = require("../../core/progress");
const { formatNumber } = require("../../core/format");
const { toDateOnly, addDays } = require("../../core/date");
const { emptyNextEarnings } = require("../calendar/shared");
const { fetchHkBoardMeetings } = require("../calendar/hk");
const { fetchHkQuotes, fetchHkMainIndicators, hkF10Url, hkStockUrl } = require("../hk/market");
const { rankingOptionsFingerprint } = require("./options");
const { attachAnnouncementReactions } = require("./reactions");

const HK_RANKING_VERSION = 2;
const HK_UNIVERSE_SIZE = 160;

function reportTypeLabel(code) {
  return ({ "001": "年报", "002": "中期", "003": "季报" })[String(code || "")] || "财报";
}

function metric(value, growthPct, label) {
  const number = Number(value);
  return {
    concept: label,
    current: Number.isFinite(number) ? { value: number, display: formatNumber(number) } : null,
    prior: null,
    growthPct: Number.isFinite(Number(growthPct)) ? Number(growthPct) / 100 : null,
    turnaround: false
  };
}

function growthPoints(value, levels) {
  const pct = Number(value);
  if (!Number.isFinite(pct)) return 0;
  for (const [threshold, points] of levels) if (pct >= threshold) return points;
  return 0;
}

function hkScore(indicator) {
  const revenue = Number(indicator.OPERATE_INCOME_YOY);
  const profit = Number(indicator.HOLDER_PROFIT_YOY);
  const roe = Number(indicator.ROE_AVG);
  const margin = Number(indicator.NET_PROFIT_RATIO);
  let score = 0;
  const reasons = [];
  const revenueScore = growthPoints(revenue, [[50, 32], [25, 22], [10, 12], [0, 4]]);
  const profitScore = growthPoints(profit, [[100, 32], [50, 25], [25, 17], [10, 10], [0, 3]]);
  score += revenueScore + profitScore;
  if (revenueScore) reasons.push(`营收同比 ${revenue.toFixed(1)}%`);
  if (profitScore) reasons.push(`股东应占利润同比 ${profit.toFixed(1)}%`);
  if (Number.isFinite(roe) && roe >= 20) {
    score += 16;
    reasons.push(`ROE ${roe.toFixed(1)}%`);
  } else if (Number.isFinite(roe) && roe >= 12) {
    score += 9;
    reasons.push(`ROE ${roe.toFixed(1)}%`);
  }
  if (Number.isFinite(margin) && margin >= 20) {
    score += 12;
    reasons.push(`净利率 ${margin.toFixed(1)}%`);
  } else if (Number.isFinite(margin) && margin >= 10) {
    score += 6;
    reasons.push(`净利率 ${margin.toFixed(1)}%`);
  }
  return { score: Math.min(100, score), reasons };
}

function matchesFocus(quote, queries) {
  const haystack = `${quote.symbol} ${quote.name}`.toLowerCase();
  return queries.some((query) => haystack.includes(String(query).toLowerCase().replace(/\.hk$/i, "")));
}

function hkMetricSignals(indicator, filing) {
  const revenue = Number(indicator.OPERATE_INCOME_YOY);
  const profit = Number(indicator.HOLDER_PROFIT_YOY);
  const definitions = [
    [Number.isFinite(revenue) && revenue >= 50, "营收高增长", 12, `营业收入同比增长 ${revenue.toFixed(1)}%`],
    [Number.isFinite(profit) && profit >= 50, "净利高增长", 12, `股东应占利润同比增长 ${profit.toFixed(1)}%`],
    [Number.isFinite(revenue) && revenue >= 25 && Number.isFinite(profit) && profit >= 25, "行业高景气度上行", 10, "营收与股东应占利润同步高增长"]
  ];
  return definitions.filter(([matched]) => matched).map(([, label, score, context]) => ({
    label,
    score,
    hits: [{ form: filing.form, filingDate: filing.filingDate, url: filing.url, context }]
  }));
}

function indicatorToRow(quote, indicator, nextMeeting, forced = false) {
  const scored = hkScore(indicator);
  const reportDate = String(indicator.REPORT_DATE || "").slice(0, 10);
  const netMargin = Number(indicator.NET_PROFIT_RATIO);
  const grossMargin = Number(indicator.GROSS_PROFIT_RATIO);
  const filing = {
    form: reportTypeLabel(indicator.DATE_TYPE_CODE),
    reportDate,
    filingDate: String(indicator.NOTICE_DATE || indicator.PUBLISH_DATE || reportDate).slice(0, 10),
    url: hkF10Url(quote.symbol),
    primaryDocument: "东方财富港股财务指标"
  };
  const signals = hkMetricSignals(indicator, filing);
  return {
    symbol: quote.symbol,
    name: indicator.SECURITY_NAME_ABBR || quote.name,
    marketCap: quote.marketCap,
    stockUrl: hkStockUrl(quote.symbol),
    score: scored.score,
    reasons: scored.reasons,
    highlight: scored.score >= 55 || signals.length >= 2,
    forced,
    sourceType: "financialReport",
    filing,
    nextEarnings: nextMeeting
      ? {
          date: nextMeeting.date,
          reportDate: "",
          label: nextMeeting.purpose || "业绩会议",
          time: "",
          source: "香港交易所董事会会议通知",
          status: "scheduled",
          note: nextMeeting.period || ""
        }
      : emptyNextEarnings("香港交易所董事会会议通知", "港交所暂未列出下一次董事会业绩会议"),
    metrics: {
      revenue: metric(indicator.OPERATE_INCOME, indicator.OPERATE_INCOME_YOY, "营业收入"),
      netIncome: metric(indicator.HOLDER_PROFIT, indicator.HOLDER_PROFIT_YOY, "股东应占利润"),
      grossMargin: Number.isFinite(grossMargin) ? grossMargin / 100 : null,
      netMargin: Number.isFinite(netMargin) ? netMargin / 100 : null,
      grossMarginDelta: null,
      operatingMarginDelta: null
    },
    customFindings: [
      Number.isFinite(Number(indicator.ROE_AVG)) ? { label: `ROE ${Number(indicator.ROE_AVG).toFixed(1)}%`, value: "最新报告期" } : null,
      Number.isFinite(netMargin) ? { label: `净利率 ${netMargin.toFixed(1)}%`, value: "最新报告期" } : null
    ].filter(Boolean),
    signals
  };
}

async function getHkRankings(force = false, options, progress = null) {
  const today = toDateOnly(new Date());
  const start = toDateOnly(addDays(new Date(), -370));
  const cacheName = `hk-rankings-v${HK_RANKING_VERSION}-${today}-${rankingOptionsFingerprint(options)}.json`;
  if (!force) {
    const cached = await readCache(cacheName, RANKING_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  const startedAt = Date.now();
  emitProgress(progress, "hk-universe", "读取港股主板行情并按市值建立分析池");
  const quotes = (await fetchHkQuotes(force)).sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0));
  const focusQuotes = quotes.filter((quote) => matchesFocus(quote, options.focusCompanyQueries));
  const universeMap = new Map(quotes.slice(0, HK_UNIVERSE_SIZE).map((quote) => [quote.symbol, quote]));
  focusQuotes.forEach((quote) => universeMap.set(quote.symbol, quote));
  const universe = [...universeMap.values()];
  emitProgress(progress, "hk-financials", `读取 ${universe.length} 家港股最新财务指标`);
  const indicatorResults = await mapLimit(universe, 8, async (quote) => ({
    quote,
    indicators: await fetchHkMainIndicators(quote.symbol, force)
  }));
  const todayDate = today;
  let meetings = [];
  try {
    meetings = await fetchHkBoardMeetings(force);
  } catch {
    meetings = [];
  }
  const nextMeetingMap = new Map();
  meetings
    .filter((meeting) => meeting.date >= todayDate && Number(meeting.symbol) < 10000)
    .sort((a, b) => a.date.localeCompare(b.date))
    .forEach((meeting) => {
      if (!nextMeetingMap.has(meeting.symbol)) nextMeetingMap.set(meeting.symbol, meeting);
    });
  const failures = [];
  const allRows = [];
  for (const result of indicatorResults) {
    if (result?.error) {
      failures.push({ symbol: result.item?.symbol || "", name: result.item?.name || "", reason: result.error });
      continue;
    }
    const latest = (result.indicators || []).find((item) => String(item.REPORT_DATE || "").slice(0, 10) >= start);
    if (!latest) continue;
    allRows.push(indicatorToRow(
      result.quote,
      latest,
      nextMeetingMap.get(result.quote.symbol),
      matchesFocus(result.quote, options.focusCompanyQueries)
    ));
  }
  allRows.sort((a, b) => b.score - a.score || (b.marketCap || 0) - (a.marketCap || 0));
  const brightRows = allRows.filter((row) => row.score >= 12 || row.forced);
  const rows = brightRows.slice(0, options.analysisLimit);
  for (const forcedRow of allRows.filter((row) => row.forced)) {
    if (!rows.some((row) => row.symbol === forcedRow.symbol)) rows.push(forcedRow);
  }
  await attachAnnouncementReactions(rows, "hk", force, progress);
  const missingQueries = options.focusCompanyQueries.filter((query) => !focusQuotes.some((quote) => matchesFocus(quote, [query])));
  const diagnostics = {
    counts: { manualCompanyMissing: missingQueries.length, financialFetchFailures: failures.length },
    manualCompanyMissing: missingQueries.map((query) => ({ query, reason: "港股主板行情未匹配该代码或公司名" })),
    financialFetchFailures: failures
  };
  const payload = {
    market: "hk",
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    range: { start, today, label: "港股最新报告期" },
    reportingFrame: { label: "最近 12 个月最新报告期", frame: `hk-latest-${today}` },
    analysisOptions: {
      analysisLimit: options.analysisLimit,
      method: "港股主板市值前160家公司最新财务指标规则评分",
      usesLLM: false,
      focusCompanyQueries: options.focusCompanyQueries
    },
    source: {
      filings: "东方财富港股 F10 主要财务指标",
      universe: "东方财富港股主板行情（按总市值筛选）",
      nextEarnings: "香港交易所董事会会议通知"
    },
    totals: {
      configured: universe.length,
      scanned: allRows.length,
      candidates: brightRows.length,
      analyzable: allRows.length,
      selectedForAnalysis: rows.length,
      enriched: rows.length,
      ranked: rows.length,
      forced: rows.filter((row) => row.forced).length
    },
    diagnostics,
    rows
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = { HK_RANKING_VERSION, HK_UNIVERSE_SIZE, hkScore, indicatorToRow, getHkRankings };
