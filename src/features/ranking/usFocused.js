const {
  PROFILE_TTL,
  NEXT_EARNINGS_LOOKAHEAD_DAYS,
  RANKING_MIN_SCORE
} = require("../../config/serviceSettings");
const { cachedSecJson } = require("../../clients/sec");
const { mapLimit } = require("../../core/async");
const { emitProgress } = require("../../core/progress");
const { normalizeTicker, cikPad } = require("../../core/symbols");
const {
  getNextNasdaqEarningsMap
} = require("../calendar/us");
const { emptyNextEarnings } = require("../calendar/shared");
const {
  createRankingDiagnostics,
  diagnosticsCounts
} = require("./diagnostics");
const { parseRankingOptions } = require("./options");
const { recentDisclosureRange } = require("./ranges");
const { attachAnnouncementReactions } = require("./reactions");
const {
  scoreMetrics,
  customFindingsFromMetrics,
  metricPayload
} = require("./scoring");
const { scanSignals } = require("./textScan");
const {
  resolveCandidateFiling,
  buildEarningsReleaseCandidate,
  enrichFrameCandidate,
  hasCurrentStructuredFacts,
  buildCompanyfactsCandidate
} = require("./usCandidates");
const {
  zipFilings,
  latestFilingByForms
} = require("../us/filings");
const { latestMetricFact } = require("../us/frameMetrics");
const { usStockLinks, stockUrl, secFilingUrl } = require("../us/market");
const { loadTickerMap, resolveTickerQueries } = require("../universe");

function focusedMetricScore(rawMetrics, options) {
  const score = scoreMetrics(rawMetrics, options);
  if (score.reasons.length) return score;
  return { ...score, reasons: ["指定分析：未触发当前亮眼条件，仍展示财务评分"] };
}

function candidateMetricDate(candidate) {
  const metrics = candidate?.rawMetrics || {};
  return [
    metrics.revenue?.current?.end,
    metrics.netIncome?.current?.end,
    candidate?.filing?.reportDate,
    candidate?.filing?.filingDate
  ]
    .filter(Boolean)
    .sort()
    .at(-1) || "";
}

async function focusedUsRankingRow(company, options, force = false, diagnostics = null) {
  const symbol = normalizeTicker(company.ticker);
  const range = recentDisclosureRange();
  let structuredCandidate = null;
  let structuredError = null;
  try {
    structuredCandidate = await buildCompanyfactsCandidate(
      {
        symbol,
        sources: ["manual"],
        calendarDates: [],
        forced: true,
        manualQueries: company.queries || []
      },
      company,
      force,
      options
    );
    if (structuredCandidate && hasCurrentStructuredFacts(structuredCandidate.rawMetrics, options)) {
      const releaseCandidate = await buildEarningsReleaseCandidate(
        {
          symbol,
          sources: ["manual"],
          calendarDates: [],
          forced: true,
          manualQueries: company.queries || []
        },
        company,
        range,
        force,
        options
      );
      if (releaseCandidate && candidateMetricDate(releaseCandidate) > candidateMetricDate(structuredCandidate)) {
        return {
          ...(await enrichFrameCandidate(releaseCandidate, range, force, diagnostics, options)),
          analysisCache: "focused-release-newer-than-companyfacts"
        };
      }
      const resolved = await resolveCandidateFiling(structuredCandidate, range, force, diagnostics);
      return {
        ...(await enrichFrameCandidate(resolved, range, force, diagnostics, options)),
        analysisCache: "focused-companyfacts"
      };
    }
  } catch (error) {
    structuredError = error;
    if (diagnostics) {
      diagnostics.enrichFailures.push({
        symbol,
        name: company.name || symbol,
        reason: "指定公司读取 SEC companyfacts JSON 失败，尝试回退到 8-K/6-K earnings release",
        error: error.message
      });
    }
  }
  try {
    const releaseCandidate = await buildEarningsReleaseCandidate(
      {
        symbol,
        sources: ["manual"],
        calendarDates: [],
        forced: true,
        manualQueries: company.queries || []
      },
      company,
      range,
      force,
      options
    );
    if (releaseCandidate) {
      return {
        ...(await enrichFrameCandidate(releaseCandidate, range, force, diagnostics, options)),
        analysisCache: "focused-release-fallback"
      };
    }
  } catch (error) {
    if (diagnostics) {
      diagnostics.enrichFailures.push({
        symbol,
        name: company.name || symbol,
        reason: "指定公司 companyfacts JSON 缺少当前期核心指标后，扫描 8-K/6-K earnings release 失败",
        error: error.message
      });
    }
  }
  if (!structuredCandidate) {
    throw structuredError || new Error("SEC companyfacts JSON 和 earnings release 都没有可用数据");
  }
  const rawMetrics = structuredCandidate.rawMetrics;
  const metricScore = focusedMetricScore(rawMetrics, options);
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(company.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, force, PROFILE_TTL);
  const filings = zipFilings(submissions.filings?.recent);
  const filing = latestFilingByForms(filings, ["10-Q", "10-K", "20-F", "40-F"]);
  const signals = filing
    ? await scanSignals(company.cik, filings, filing, range, force, diagnostics, symbol, options)
    : [];
  const signalScore = signals.reduce((sum, item) => sum + item.score, 0);
  const customFindings = customFindingsFromMetrics(rawMetrics, options);
  const score = Math.min(100, Math.round(metricScore.score + Math.min(35, signalScore)));
  const highlight =
    score >= 70 ||
    customFindings.length > 0 ||
    signals.length >= 2 ||
    signals.some((signal) =>
      ["产品供不应求", "供给偏紧", "需求旺盛", "产品价格中枢持续上涨"].includes(signal.label)
    );
  const fallbackEnd = rawMetrics.revenue.current?.end || rawMetrics.netIncome.current?.end || "";
  const fallbackFact = latestMetricFact(rawMetrics);
  return {
    symbol,
    name: structuredCandidate.submissionsName || company.name || symbol,
    exchange: company.exchange || "",
    score: Math.min(100, Math.max(0, score)),
    highlight,
    forced: true,
    manualQueries: company.queries || [],
    reasons: metricScore.reasons,
    signals,
    customFindings,
    filing: filing
      ? {
          form: filing.form,
          filingDate: filing.filingDate,
          reportDate: filing.reportDate || fallbackEnd,
          accessionNumber: filing.accessionNumber,
          primaryDocument: filing.primaryDocument,
          url: secFilingUrl(company.cik, filing.accessionNumber, filing.primaryDocument)
        }
      : {
          form: fallbackFact?.form || "SEC companyfacts",
          filingDate: fallbackFact?.filed || "",
          reportDate: fallbackEnd,
          accessionNumber: fallbackFact?.accn || "",
          primaryDocument: "",
          url: `https://www.sec.gov/edgar/browse/?CIK=${company.cik}&owner=exclude`
        },
    stockUrl: stockUrl(symbol),
    stockLinks: usStockLinks(symbol),
    metrics: {
      revenue: metricPayload(rawMetrics.revenue),
      netIncome: metricPayload(rawMetrics.netIncome),
      epsDiluted: metricPayload(rawMetrics.epsDiluted),
      operatingCashFlow: metricPayload(rawMetrics.operatingCashFlow),
      grossMargin: rawMetrics.grossMargin,
      grossMarginDelta: rawMetrics.grossMarginDelta,
      operatingMargin: rawMetrics.operatingMargin,
      operatingMarginDelta: rawMetrics.operatingMarginDelta
    },
    analysisCache: "focused-companyfacts-partial"
  };
}

async function getFocusedUsRankings(force = false, options = parseRankingOptions(), progress = null) {
  const startedAt = Date.now();
  const range = recentDisclosureRange();
  const frameInfo = { frame: `recent-${range.start}-${range.today}`, label: range.label };
  emitProgress(progress, "ticker", "解析指定公司并匹配 SEC CIK");
  const tickerMap = await loadTickerMap(force);
  const manualCompanies = resolveTickerQueries(tickerMap, options.focusCompanyQueries);
  const diagnostics = createRankingDiagnostics();
  emitProgress(progress, "focused-analysis", `分析指定公司 ${manualCompanies.matches.length} 家`, {
    requested: options.focusCompanyQueries.length,
    matched: manualCompanies.matches.length
  });
  const rowsRaw = await mapLimit(manualCompanies.matches, 3, (company) =>
    focusedUsRankingRow(company, options, force, diagnostics)
  );
  const rows = rowsRaw
    .filter((row) => !row?.error)
    .sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  const nextEarnings = await getNextNasdaqEarningsMap(
    rows.map((row) => row.symbol),
    force,
    progress
  );
  for (const row of rows) {
    row.nextEarnings =
      nextEarnings.bySymbol[row.symbol] ||
      emptyNextEarnings(
        "Nasdaq earnings calendar",
        `未来 ${NEXT_EARNINGS_LOOKAHEAD_DAYS} 天 Nasdaq 日历未找到下一次财报日期`
      );
  }
  await attachAnnouncementReactions(rows, "us", force, progress);
  const failures = rowsRaw
    .filter((row) => row?.error)
    .map((row) => ({
      query: row.item?.queries?.join(", ") || row.item?.ticker || "",
      symbol: row.item?.ticker || "",
      reason: row.error
    }));
  diagnostics.manualCompanyMissing.push(...manualCompanies.missing, ...failures);
  diagnostics.counts = diagnosticsCounts(diagnostics);
  return {
    market: "us",
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    range,
    reportingFrame: frameInfo,
    analysisOptions: {
      analysisLimit: options.analysisLimit,
      reuseAnalysis: options.reuseAnalysis,
      minScore: RANKING_MIN_SCORE,
      method: "指定公司快速分析：SEC companyfacts JSON 优先；仅缺核心指标时回退 8-K/6-K earnings-release",
      usesLLM: false,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      customKeywordRules: options.customKeywordRules,
      focusCompanyQueries: options.focusCompanyQueries
    },
    source: {
      filings: "SEC companyfacts JSON + submissions; 8-K/6-K earnings-release only as numeric fallback",
      text: "指定公司快速路径扫描匹配公司的 SEC 主文档文本",
      universe: "manual focus companies",
      nextEarnings: "Nasdaq earnings calendar",
      priceReaction: "Nasdaq historical daily close"
    },
    nextEarningsStats: nextEarnings.stats,
    totals: {
      configured: manualCompanies.matches.length,
      staticUniverse: 0,
      calendarUniverse: 0,
      combinedUniverse: manualCompanies.matches.length,
      scanned: manualCompanies.matches.length,
      candidates: rows.length,
      analyzable: rows.length,
      selectedForAnalysis: rows.length,
      enriched: rows.length,
      ranked: rows.length,
      forced: rows.length,
      diagnostics: diagnostics.counts
    },
    diagnostics,
    rows,
    cache: "fresh"
  };
}

module.exports = {
  candidateMetricDate,
  getFocusedUsRankings
};
