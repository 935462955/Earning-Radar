const {
  ANALYSIS_CACHE_TTL,
  RELEASE_CANDIDATE_CACHE_TTL
} = require("../../config/serviceSettings");
const { cachedSecJson } = require("../../clients/sec");
const { sourceSet } = require("../../core/collections");
const { readCache, writeCache } = require("../../core/cache");
const { normalizeTicker, cikPad } = require("../../core/symbols");
const { latestDate } = require("../../core/date");
const {
  sortFinancialPoints,
  rawMetricsFromFinancialPoints
} = require("../financials/points");
const { getUsFinancials } = require("../financials/service");
const {
  analysisCacheName
} = require("./candidates");
const {
  candidateSummary,
  mergeDiagnostics,
  createCandidateDiagnosticsDelta
} = require("./diagnostics");
const {
  releaseCandidateCacheName,
  hydrateEarningsReleaseCandidate
} = require("./releaseCandidates");
const {
  scoreMetrics,
  customFindingsFromMetrics,
  metricPayload
} = require("./scoring");
const {
  shouldScanTextSignals,
  scanSignals
} = require("./textScan");
const {
  zipFilings,
  inDateRange,
  latestEarningsReleaseFilings,
  latestFormalFilingAfter,
  latestFilingByForms,
  findFilingForAccessions
} = require("../us/filings");
const { parseEarningsReleaseFiling } = require("../us/earningsRelease");
const { latestMetricFact } = require("../us/frameMetrics");
const { usStockLinks, stockUrl, secFilingUrl } = require("../us/market");

async function resolveCandidateFiling(candidate, range, force, diagnostics) {
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(candidate.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, force);
  const filings = zipFilings(submissions.filings?.recent);
  let filing =
    candidate.filing?.accessionNumber && inDateRange(candidate.filing.filingDate, range.start, range.today)
      ? candidate.filing
      : findFilingForAccessions(filings, candidate.accessions, range);
  if (!filing && candidate.forced) {
    filing = latestFilingByForms(filings, ["10-Q", "10-K", "20-F", "40-F"]);
  }
  if (!filing && diagnostics) {
    diagnostics.filingMissing.push({
      ...candidateSummary(candidate, "SEC submissions 中没有匹配最近披露窗口的 10-Q/10-K/20-F/40-F"),
      accessions: candidate.accessions
    });
  }
  return {
    ...candidate,
    filings,
    filing,
    submissionsName: submissions.name
  };
}

async function buildEarningsReleaseCandidate(universeItem, company, range, force, options) {
  const sameDayCalendarCompany = latestDate(universeItem.calendarDates) === range.today;
  const filingForce = force || sameDayCalendarCompany;
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(company.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, filingForce);
  const filings = zipFilings(submissions.filings?.recent);
  const releaseFilings = latestEarningsReleaseFilings(filings, range);
  const latestFormalFiling = latestFormalFilingAfter(filings, releaseFilings[0], range);
  const cacheName = releaseCandidateCacheName(universeItem.symbol, range, releaseFilings, latestFormalFiling);
  if (options.reuseAnalysis) {
    const cached = await readCache(cacheName, RELEASE_CANDIDATE_CACHE_TTL);
    const candidate = hydrateEarningsReleaseCandidate(cached, universeItem, company, options);
    if (candidate) return candidate;
  }
  for (const filing of releaseFilings) {
    const parsed = await parseEarningsReleaseFiling(company.cik, filing, filingForce);
    if (!parsed?.rawMetrics) continue;
    const metricScore = scoreMetrics(parsed.rawMetrics, options);
    if (metricScore.score <= 0 && !universeItem?.forced) continue;
    const formalFiling = latestFormalFilingAfter(filings, filing, range);
    const displayFiling = formalFiling || parsed.filing;
    const candidate = {
      symbol: universeItem.symbol,
      company,
      cik: company.cik,
      sources: sourceSet(...(universeItem.sources || []), "earnings-release"),
      calendarDates: universeItem.calendarDates || [],
      forced: universeItem.forced || false,
      manualQueries: universeItem.manualQueries || [],
      rawMetrics: parsed.rawMetrics,
      metricScore,
      accessions: [filing.accessionNumber],
      filings,
      filing: displayFiling,
      submissionsName: submissions.name,
      releaseSource: "SEC 8-K/6-K earnings release",
      releaseFiling: parsed.filing,
      releaseCache: "fresh"
    };
    if (options.reuseAnalysis) {
      await writeCache(cacheName, {
        symbol: universeItem.symbol,
        cik: company.cik,
        rawMetrics: parsed.rawMetrics,
        filing: displayFiling,
        releaseFiling: parsed.filing,
        accessions: [filing.accessionNumber],
        submissionsName: submissions.name,
        releaseSource: "SEC 8-K/6-K earnings release",
        generatedAt: new Date().toISOString()
      });
    }
    return candidate;
  }
  return null;
}

async function enrichFrameCandidate(candidate, range, force, diagnostics, options) {
  const filings = candidate.filings || [];
  const filing = candidate.filing || findFilingForAccessions(filings, candidate.accessions, range);
  const signals =
    filing && shouldScanTextSignals(candidate.metricScore, candidate.rawMetrics)
      ? await scanSignals(candidate.cik, filings, filing, range, force, diagnostics, candidate.symbol, options)
      : [];
  const signalScore = signals.reduce((sum, item) => sum + item.score, 0);
  const customFindings = customFindingsFromMetrics(candidate.rawMetrics, options);
  const score = Math.min(100, Math.round(candidate.metricScore.score + Math.min(35, signalScore)));
  const highlight =
    score >= 70 ||
    customFindings.length > 0 ||
    signals.length >= 2 ||
    signals.some((signal) =>
      ["产品供不应求", "供给偏紧", "需求旺盛", "产品价格中枢持续上涨"].includes(signal.label)
    );

  const fallbackEnd =
    candidate.rawMetrics.revenue.current?.end || candidate.rawMetrics.netIncome.current?.end || "";
  const fallbackFact = latestMetricFact(candidate.rawMetrics);

  return {
    symbol: candidate.symbol,
    name:
      candidate.company.name ||
      candidate.submissionsName ||
      candidate.rawMetrics.revenue.current?.entityName ||
      candidate.symbol,
    exchange: candidate.company.exchange || "",
    score,
    highlight,
    forced: candidate.forced || false,
    manualQueries: candidate.manualQueries || [],
    reasons:
      candidate.metricScore.reasons.length || !candidate.forced
        ? candidate.metricScore.reasons
        : ["指定分析：未触发亮眼条件"],
    signals,
    customFindings,
    filing: filing
      ? {
          form: filing.form,
          filingDate: filing.filingDate,
          reportDate: filing.reportDate || fallbackEnd,
          accessionNumber: filing.accessionNumber,
          primaryDocument: filing.primaryDocument,
          url: secFilingUrl(candidate.cik, filing.accessionNumber, filing.primaryDocument)
        }
      : {
          form: fallbackFact?.form || "SEC frame",
          filingDate: fallbackFact?.filed || "",
          reportDate: fallbackEnd,
          accessionNumber: candidate.accessions[0] || fallbackFact?.accn || "",
          primaryDocument: "",
          url: `https://www.sec.gov/edgar/browse/?CIK=${candidate.cik}&owner=exclude`
        },
    stockUrl: stockUrl(candidate.symbol),
    stockLinks: usStockLinks(candidate.symbol),
    metrics: {
      revenue: metricPayload(candidate.rawMetrics.revenue),
      netIncome: metricPayload(candidate.rawMetrics.netIncome),
      epsDiluted: metricPayload(candidate.rawMetrics.epsDiluted),
      operatingCashFlow: metricPayload(candidate.rawMetrics.operatingCashFlow),
      grossMargin: candidate.rawMetrics.grossMargin,
      grossMarginDelta: candidate.rawMetrics.grossMarginDelta,
      operatingMargin: candidate.rawMetrics.operatingMargin,
      operatingMarginDelta: candidate.rawMetrics.operatingMarginDelta
    }
  };
}

async function enrichFrameCandidateWithCache(candidate, range, force, diagnostics, options, frameInfo) {
  const cacheName = analysisCacheName(candidate, range, frameInfo, options);
  if (options.reuseAnalysis) {
    const cached = await readCache(cacheName, ANALYSIS_CACHE_TTL);
    if (cached?.row) {
      diagnostics.analysisCacheHits += 1;
      mergeDiagnostics(diagnostics, cached.diagnosticsDelta);
      return {
        ...cached.row,
        forced: candidate.forced || cached.row.forced || false,
        manualQueries: candidate.manualQueries || cached.row.manualQueries || [],
        analysisCache: "hit"
      };
    }
  }
  diagnostics.analysisCacheMisses += 1;
  const diagnosticsDelta = createCandidateDiagnosticsDelta();
  const row = await enrichFrameCandidate(candidate, range, force, diagnosticsDelta, options);
  await writeCache(cacheName, {
    row,
    diagnosticsDelta,
    generatedAt: new Date().toISOString()
  });
  mergeDiagnostics(diagnostics, diagnosticsDelta);
  return { ...row, analysisCache: "fresh" };
}

function hasCurrentStructuredFacts(rawMetrics, options = {}) {
  return Boolean(
    rawMetrics?.revenue?.current ||
      rawMetrics?.netIncome?.current ||
      (options.includeCashFlow && rawMetrics?.operatingCashFlow?.current)
  );
}

async function buildCompanyfactsCandidate(universeItem, company, force, options) {
  const symbol = normalizeTicker(universeItem.symbol || company.ticker || "");
  const financials = await getUsFinancials(symbol, force, { includeMarketCap: false });
  const points = sortFinancialPoints(financials.quarterly?.length ? financials.quarterly : financials.annual || []);
  const rawMetrics = rawMetricsFromFinancialPoints(points);
  if (!hasCurrentStructuredFacts(rawMetrics, options) && !universeItem?.forced) return null;
  const metricScore = scoreMetrics(rawMetrics, options);
  if (metricScore.score <= 0 && !universeItem?.forced) return null;
  return {
    symbol,
    company,
    cik: company.cik,
    sources: sourceSet(...(universeItem.sources || []), "companyfacts"),
    calendarDates: universeItem.calendarDates || [],
    forced: universeItem.forced || false,
    manualQueries: universeItem.manualQueries || [],
    rawMetrics,
    metricScore,
    accessions: [],
    submissionsName: financials.name || company.name,
    structuredSource: "SEC companyfacts JSON"
  };
}

module.exports = {
  resolveCandidateFiling,
  buildEarningsReleaseCandidate,
  enrichFrameCandidate,
  enrichFrameCandidateWithCache,
  hasCurrentStructuredFacts,
  buildCompanyfactsCandidate
};
