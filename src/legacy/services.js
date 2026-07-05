const { PORT, SEC_USER_AGENT } = require("../config/runtime");
const {
  PROFILE_TTL,
  RANKING_TTL,
  LLM_ANALYSIS_TTL,
  ANALYSIS_CACHE_TTL,
  RELEASE_CANDIDATE_CACHE_TTL,
  NEXT_EARNINGS_LOOKAHEAD_DAYS,
  RANKING_DISCLOSURE_LOOKBACK_DAYS,
  EARNINGS_RELEASE_LOOKBACK_DAYS,
  RANKING_MIN_SCORE
} = require("../config/serviceSettings");
const { fetchEastmoneyPaged } = require("../clients/eastmoney");
const { cachedSecJson } = require("../clients/sec");
const {
  fetchAshareQuotes
} = require("../features/ashare/market");
const { getNextAshareAppointmentMapForRows } = require("../features/ashare/appointments");
const { isAshareRow } = require("../features/ashare/filters");
const {
  fetchAshareForecastRowsForRange,
  attachAshareForecastNotices,
  fetchAsharePerformanceNoticeMap
} = require("../features/ashare/forecastData");
const {
  ashareRowSymbol,
  dedupeAshareActualRows,
  mergeAshareRankingCandidates,
  resolveAshareRowQueries
} = require("../features/ashare/rankingCandidates");
const {
  ashareRowToRanking,
  ashareForecastRowToRanking
} = require("../features/ashare/rankingRows");
const {
  scanAsharePdfSignals,
  mergeTextSignalsIntoRankingRow
} = require("../features/ashare/textSignals");
const {
  ashareForecastNetIncome
} = require("../features/ashare/forecastMetrics");
const {
  buildAshareCashFlowLookups,
  ashareCashFlowMetricForRow,
  buildAshareNetIncomeQoqLookups,
  ashareNetIncomeQoqMetric
} = require("../features/ashare/quarterMetrics");
const {
  ashareReportInfo,
  asharePeriodLabel,
  nextAshareReportInfo,
  ashareForecastNoticeDate,
  ashareDisclosureTiming,
  ashareForecastReportDate,
  ashareForecastGroupKey,
  groupAshareForecastRows,
  isAshareForecastInDisclosureRange
} = require("../features/ashare/reporting");
const {
  ashareNoticeKey,
  fetchAshareReportNoticeMap
} = require("../features/ashare/reportNotices");
const {
  getUsCompanyProfiles: getCompanyProfiles,
  getAshareCompanyProfiles
} = require("../features/companyProfiles/service");
const {
  stableAnalysisInputForHash,
  buildFinancialAnalysisContext
} = require("../features/analysis/context");
const {
  financialAnalysisCacheSymbol,
  financialAnalysisExactCacheName,
  financialAnalysisLegacyExactCacheName,
  financialAnalysisLatestCacheName,
  readAnyFinancialAnalysisCache
} = require("../features/analysis/cache");
const {
  ANALYSIS_PROVIDER,
  callConfiguredFinancialAnalysisProvider
} = require("../features/analysis/providers");
const {
  buildAnalysisEvidencePackage
} = require("../features/analysis/evidence");
const {
  getFinancialCompanyContext,
  externalAnalysisContext,
  supplementExternalAnalysisContext
} = require("../features/analysis/externalContext");
const {
  sortFinancialPoints,
  rawMetricsFromFinancialPoints
} = require("../features/financials/points");
const {
  getUsFinancials,
  getFinancials
} = require("../features/financials/service");
const {
  emptyNextEarnings,
  getNextNasdaqEarningsMap,
  getCalendarSymbolsForRange
} = require("../features/calendar/us");
const {
  RANKING_DIAGNOSTICS_VERSION
} = require("../features/ranking/constants");
const {
  sortCandidatesByDisclosureTime,
  isBrightRankingRow,
  analysisCacheName
} = require("../features/ranking/candidates");
const {
  compareRankingRows,
  sortRankingRows
} = require("../features/ranking/rows");
const {
  selectLimitedItems,
  selectDisplayRowsWithForced
} = require("../features/ranking/selection");
const {
  sortDiagnosticsByFilingDate,
  createRankingDiagnostics,
  candidateSummary,
  diagnosticsCounts,
  mergeDiagnostics,
  createCandidateDiagnosticsDelta
} = require("../features/ranking/diagnostics");
const {
  parseRankingOptions,
  rankingOptionsFingerprint
} = require("../features/ranking/options");
const {
  recentDisclosureRange,
  reportingFrame
} = require("../features/ranking/ranges");
const {
  releaseCandidateCacheName,
  hydrateEarningsReleaseCandidate
} = require("../features/ranking/releaseCandidates");
const {
  attachAnnouncementReactions
} = require("../features/ranking/reactions");
const {
  formatNumber,
  scoreMetrics,
  customFindingsFromMetrics,
  metricPayload
} = require("../features/ranking/scoring");
const {
  shouldScanTextSignals,
  scanSignals
} = require("../features/ranking/textScan");
const {
  EARNINGS_RELEASE_FORMS,
  zipFilings,
  inDateRange,
  latestEarningsReleaseFilings,
  latestFormalFilingAfter,
  latestFilingByForms,
  findFilingForAccessions
} = require("../features/us/filings");
const { parseEarningsReleaseFiling } = require("../features/us/earningsRelease");
const {
  loadFrameMetrics,
  metricsFromFrames,
  accessionsFromMetrics,
  latestMetricFact
} = require("../features/us/frameMetrics");
const { usStockLinks, stockUrl, secFilingUrl } = require("../features/us/market");
const { mapLimit } = require("../core/async");
const { sourceSet } = require("../core/collections");
const { hashKey, readCache, writeCache } = require("../core/cache");
const { toDateOnly, parseDate, addDays, dateRange, latestDate, ashareDate } = require("../core/date");
const { emitProgress } = require("../core/progress");
const { normalizeTicker, cikPad } = require("../core/symbols");
const { loadUniverse, loadTickerMap, resolveTickerQueries } = require("../features/universe");
const ASHARE_DATA_FILTER_VERSION = 16;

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
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(company.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, force);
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
    const parsed = await parseEarningsReleaseFiling(company.cik, filing, force);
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

function focusedMetricScore(rawMetrics, options) {
  const score = scoreMetrics(rawMetrics, options);
  if (score.reasons.length) return score;
  return { ...score, reasons: ["指定分析：未触发当前亮眼条件，仍展示财务评分"] };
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

async function getRankings(force = false, options = parseRankingOptions(), progress = null) {
  if (options.focusCompanyQueries.length) {
    return getFocusedUsRankings(force, options, progress);
  }
  const range = recentDisclosureRange();
  const secFrameInfo = reportingFrame();
  const frameInfo = { frame: `recent-${range.start}-${range.today}`, label: range.label };
  const optionsHash = rankingOptionsFingerprint(options);
  const cacheName = `rankings-${frameInfo.frame}-${optionsHash}.json`;
  emitProgress(progress, "cache", force ? "强制刷新：跳过排名缓存" : "检查排名缓存");
  if (!force) {
    const cached = await readCache(cacheName, RANKING_TTL);
    if (cached?.diagnostics?.version === RANKING_DIAGNOSTICS_VERSION) {
      emitProgress(progress, "cache", "命中排名缓存，准备返回结果", {
        ranked: cached.totals?.ranked || 0,
        generatedAt: cached.generatedAt
      });
      return { ...cached, cache: "hit" };
    }
  }

  const startedAt = Date.now();
  const diagnostics = createRankingDiagnostics();
  emitProgress(progress, "universe", "读取静态股票池");
  const universe = await loadUniverse();
  emitProgress(progress, "calendar", `读取最近披露窗口 Nasdaq 日历：${range.start} 至 ${range.today}`);
  const calendarUniverse = await getCalendarSymbolsForRange(range, force, diagnostics, progress);
  emitProgress(progress, "ticker", "读取 SEC ticker/CIK 映射");
  const tickerMap = await loadTickerMap(force);
  const manualCompanies = resolveTickerQueries(tickerMap, options.focusCompanyQueries);
  diagnostics.manualCompanyMissing.push(...manualCompanies.missing);
  emitProgress(progress, "frames", `读取 SEC frames 指标：${secFrameInfo.frame} / ${secFrameInfo.priorFrame}`);
  const frameMaps = await loadFrameMetrics(secFrameInfo, force, diagnostics);
  emitProgress(progress, "score", "合并股票池并计算增长评分", {
    staticSymbols: universe.symbols.length,
    calendarSymbols: calendarUniverse.length
  });
  const universeMap = new Map();
  for (const symbol of universe.symbols) {
    universeMap.set(symbol, { symbol, sources: ["static"], calendarDates: [] });
  }
  for (const item of calendarUniverse) {
    const existing = universeMap.get(item.symbol);
    if (existing) {
      existing.sources = sourceSet(...existing.sources, "calendar");
      existing.calendarDates = sourceSet(...existing.calendarDates, ...item.calendarDates);
      existing.calendarName = item.name;
    } else {
      universeMap.set(item.symbol, {
        symbol: item.symbol,
        sources: ["calendar"],
        calendarDates: item.calendarDates,
        calendarName: item.name
      });
    }
  }
  for (const company of manualCompanies.matches) {
    const symbol = normalizeTicker(company.ticker);
    const existing = universeMap.get(symbol);
    if (existing) {
      existing.sources = sourceSet(...existing.sources, "manual");
      existing.manualQueries = sourceSet(...(existing.manualQueries || []), ...(company.queries || []));
      existing.forced = true;
      existing.calendarName = existing.calendarName || company.name;
    } else {
      universeMap.set(symbol, {
        symbol,
        sources: ["manual"],
        calendarDates: [],
        calendarName: company.name,
        manualQueries: company.queries || [],
        forced: true
      });
    }
  }
  const universeItems = [...universeMap.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const symbols = universeItems.filter((item) => tickerMap.has(item.symbol)).map((item) => item.symbol);
  const missingSymbols = universeItems.filter((item) => !tickerMap.has(item.symbol));
  diagnostics.missingSymbols = missingSymbols.map((item) => ({
    symbol: item.symbol,
    name: item.calendarName || "",
    sources: item.sources,
    calendarDates: item.calendarDates,
    reason: "未在 SEC company_tickers_exchange.json 中匹配到 CIK"
  }));

  const candidates = [];
  const symbolsWithCurrentJsonFacts = new Set();
  let scannedForScore = 0;
  for (const symbol of symbols) {
    scannedForScore += 1;
    if (scannedForScore === 1 || scannedForScore % 500 === 0 || scannedForScore === symbols.length) {
      emitProgress(progress, "score", `计算财务增长评分 ${scannedForScore}/${symbols.length} 家`, {
        scanned: scannedForScore,
        total: symbols.length,
        candidates: candidates.length
      });
    }
    const company = tickerMap.get(symbol);
    const universeItem = universeMap.get(symbol);
    const forced = universeItem?.forced || false;
    const rawMetrics = metricsFromFrames(frameMaps, company.cik);
    const hasCurrentFacts = hasCurrentStructuredFacts(rawMetrics, options);
    if (hasCurrentFacts) symbolsWithCurrentJsonFacts.add(symbol);
    if (!hasCurrentFacts) {
      diagnostics.noCurrentFrameFacts.push({
        symbol,
        name: company.name,
        cik: company.cik,
        sources: universeItem?.sources || [],
        calendarDates: universeItem?.calendarDates || [],
        reason: `SEC frames 中没有 ${secFrameInfo.frame} 的当前营收、净利润或已启用自定义指标事实`
      });
      if (!forced) continue;
    }
    const metricScore = scoreMetrics(rawMetrics, options);
    if (metricScore.score <= 0) {
      const latestFact = latestMetricFact(rawMetrics);
      const disclosureDate = latestFact?.filed || latestDate(universeItem?.calendarDates) || "";
      diagnostics.noPositiveScore.push({
        symbol,
        name: company.name,
        cik: company.cik,
        sources: universeItem?.sources || [],
        calendarDates: universeItem?.calendarDates || [],
        filingDate: disclosureDate,
        filingDateSource: latestFact?.filed ? "sec-frame" : disclosureDate ? "calendar" : "",
        reportDate: latestFact?.end || "",
        frame: latestFact?.frame || secFrameInfo.frame,
        accessionNumber: latestFact?.accn || "",
        metricScore: metricScore.score,
        reason: forced
          ? "指定公司已强制展示；当前评分未触发营收/净利/利润率改善或自定义指标条件"
          : "已有当前期事实，但未触发营收/净利/利润率改善或自定义指标条件"
      });
      if (!forced) continue;
    }
    candidates.push({
      symbol,
      company,
      cik: company.cik,
      sources: universeItem?.sources || [],
      calendarDates: universeItem?.calendarDates || [],
      forced,
      manualQueries: universeItem?.manualQueries || [],
      rawMetrics,
      metricScore,
      accessions: accessionsFromMetrics(rawMetrics)
    });
  }
  const releaseFallbackStart = toDateOnly(
    addDays(parseDate(range.today) || new Date(), -EARNINGS_RELEASE_LOOKBACK_DAYS)
  );
  const structuredFallbackUniverseItems = universeItems.filter(
    (item) =>
      tickerMap.has(item.symbol) &&
      !symbolsWithCurrentJsonFacts.has(item.symbol) &&
      (item.forced ||
        item.sources.includes("static") ||
        (item.sources.includes("calendar") && latestDate(item.calendarDates) >= releaseFallbackStart))
  );
  emitProgress(progress, "companyfacts", `SEC frames 缺口改用 companyfacts JSON 补齐：${structuredFallbackUniverseItems.length} 家`, {
    candidates: structuredFallbackUniverseItems.length,
    since: releaseFallbackStart
  });
  let companyfactsScanned = 0;
  let companyfactsMatched = 0;
  let companyfactsFailed = 0;
  const companyfactsCandidatesRaw = await mapLimit(structuredFallbackUniverseItems, 4, async (item) => {
    const company = tickerMap.get(item.symbol);
    try {
      const candidate = await buildCompanyfactsCandidate(item, company, force, options);
      if (candidate) companyfactsMatched += 1;
      return candidate;
    } catch (error) {
      companyfactsFailed += 1;
      return { error: error.message, item };
    } finally {
      companyfactsScanned += 1;
      if (
        companyfactsScanned === 1 ||
        companyfactsScanned % 20 === 0 ||
        companyfactsScanned === structuredFallbackUniverseItems.length
      ) {
        emitProgress(
          progress,
          "companyfacts",
          `SEC companyfacts JSON 补齐 ${companyfactsScanned}/${structuredFallbackUniverseItems.length} 家`,
          {
            scanned: companyfactsScanned,
            total: structuredFallbackUniverseItems.length,
            matched: companyfactsMatched,
            failed: companyfactsFailed,
            since: releaseFallbackStart
          }
        );
      }
    }
  });
  const companyfactsErrors = companyfactsCandidatesRaw
    .filter((row) => row?.error)
    .map((row) => ({
      symbol: row.item?.symbol || "",
      name: row.item?.calendarName || row.item?.symbol || "",
      sources: row.item?.sources || [],
      calendarDates: row.item?.calendarDates || [],
      reason: "读取 SEC companyfacts JSON 失败",
      error: row.error
    }));
  diagnostics.enrichFailures.push(...companyfactsErrors);
  const companyfactsCandidates = companyfactsCandidatesRaw.filter((row) => row && !row.error);
  if (companyfactsCandidates.length) {
    const companyfactsSymbolsWithFacts = new Set(
      companyfactsCandidates
        .filter((candidate) => hasCurrentStructuredFacts(candidate.rawMetrics, options))
        .map((candidate) => candidate.symbol)
    );
    for (const symbol of companyfactsSymbolsWithFacts) symbolsWithCurrentJsonFacts.add(symbol);
    diagnostics.noCurrentFrameFacts = diagnostics.noCurrentFrameFacts.filter(
      (item) => !companyfactsSymbolsWithFacts.has(item.symbol)
    );
    candidates.push(...companyfactsCandidates);
  }

  const releaseUniverseItems = structuredFallbackUniverseItems.filter(
    (item) => !symbolsWithCurrentJsonFacts.has(item.symbol)
  );
  emitProgress(progress, "earnings-release", `companyfacts 仍缺核心指标，扫描 8-K/6-K 业绩新闻稿：${releaseUniverseItems.length} 家`, {
    candidates: releaseUniverseItems.length,
    since: releaseFallbackStart
  });
  let releaseScanned = 0;
  let releaseMatched = 0;
  let releaseFailed = 0;
  let releaseCacheHits = 0;
  let releaseCacheMisses = 0;
  const releaseCandidatesRaw = await mapLimit(releaseUniverseItems, 4, async (item) => {
    const company = tickerMap.get(item.symbol);
    try {
      const candidate = await buildEarningsReleaseCandidate(item, company, range, force, options);
      if (candidate) {
        releaseMatched += 1;
        if (candidate.releaseCache === "hit") releaseCacheHits += 1;
        else releaseCacheMisses += 1;
      }
      return candidate;
    } catch (error) {
      releaseFailed += 1;
      return { error: error.message, item };
    } finally {
      releaseScanned += 1;
      if (
        releaseScanned === 1 ||
        releaseScanned % 20 === 0 ||
        releaseScanned === releaseUniverseItems.length
      ) {
        emitProgress(
          progress,
          "earnings-release",
          `扫描最近 ${EARNINGS_RELEASE_LOOKBACK_DAYS} 天 8-K/6-K 业绩新闻稿 ${releaseScanned}/${releaseUniverseItems.length} 家`,
          {
            scanned: releaseScanned,
            total: releaseUniverseItems.length,
            matched: releaseMatched,
            failed: releaseFailed,
            cacheHits: releaseCacheHits,
            cacheMisses: releaseCacheMisses,
            since: releaseFallbackStart
          }
        );
      }
    }
  });
  const releaseErrors = releaseCandidatesRaw
    .filter((row) => row?.error)
    .map((row) => ({
      symbol: row.item?.symbol || "",
      name: row.item?.calendarName || row.item?.symbol || "",
      sources: row.item?.sources || [],
      calendarDates: row.item?.calendarDates || [],
      reason: "扫描 8-K/6-K earnings release 失败",
      error: row.error
    }));
  diagnostics.enrichFailures.push(...releaseErrors);
  const releaseCandidates = releaseCandidatesRaw.filter((row) => row && !row.error);
  if (releaseCandidates.length) {
    const releaseSymbols = new Set(releaseCandidates.map((candidate) => candidate.symbol));
    diagnostics.noCurrentFrameFacts = diagnostics.noCurrentFrameFacts.filter(
      (item) => !releaseSymbols.has(item.symbol)
    );
    candidates.push(...releaseCandidates);
  }
  const orderedCandidates = sortCandidatesByDisclosureTime(candidates);
  const candidateSelection = selectLimitedItems(orderedCandidates, { limit: options.analysisLimit });
  const selectedCandidates = candidateSelection.selected;
  diagnostics.notEnrichedDueLimit = candidateSelection.skipped
    .map((candidate) =>
      candidateSummary(
        candidate,
        `按披露时间排序后超过本次分析数量 ${options.analysisLimit}，未做 SEC 披露补全、文本扫描和最终展示`
      )
    );

  emitProgress(progress, "filings", `补全候选公司 SEC submissions 和披露日期：${selectedCandidates.length} 家`, {
    candidates: candidates.length,
    selected: selectedCandidates.length
  });
  const resolvedCandidatesRaw = await mapLimit(selectedCandidates, 4, async (candidate) => {
    return resolveCandidateFiling(candidate, range, force, diagnostics);
  });
  const resolveErrors = resolvedCandidatesRaw
    .filter((row) => row?.error)
    .map((row) => ({
      ...candidateSummary(row.item, "候选公司补全 submissions/披露日期时失败"),
      error: row.error
    }));
  diagnostics.enrichFailures.push(...resolveErrors);
  const resolvedCandidates = resolvedCandidatesRaw.filter((row) => row && !row.error);
  const analysisCandidates = sortCandidatesByDisclosureTime(
    resolvedCandidates.filter((candidate) => candidate.filing?.filingDate || candidate.forced)
  );

  emitProgress(progress, "text", `解析候选财报文本和景气度信号：${analysisCandidates.length} 家`, {
    analysisCandidates: analysisCandidates.length
  });
  const rows = await mapLimit(analysisCandidates, 4, async (candidate) => {
    return enrichFrameCandidateWithCache(candidate, range, force, diagnostics, options, frameInfo);
  });

  const errors = rows
    .filter((row) => row?.error)
    .map((row) => ({
      ...candidateSummary(row.item, "候选公司补全 submissions/财报链接时失败"),
      error: row.error
    }));
  diagnostics.enrichFailures.push(...errors);

  const successfulRows = rows.filter((row) => row && !row.error);
  const rowsInDisclosureWindow = successfulRows.filter((row) => {
    if (row.forced) return true;
    if (!row.filing.filingDate) return false;
    const inWindow = inDateRange(row.filing.filingDate, range.start, range.today);
    if (!inWindow) {
      diagnostics.filteredByDisclosureWindow.push({
        symbol: row.symbol,
        name: row.name,
        form: row.filing.form,
        filingDate: row.filing.filingDate,
        reportDate: row.filing.reportDate,
        accessionNumber: row.filing.accessionNumber,
        reason: `候选财务事实来自 ${secFrameInfo.frame} 或 companyfacts，但未找到最近披露窗口 ${range.start} 至 ${range.today} 内的财报提交`
      });
    }
    return inWindow;
  });

  const ranked = rowsInDisclosureWindow
    .filter(isBrightRankingRow)
    .sort(compareRankingRows);
  diagnostics.noPositiveScore.push(
    ...rowsInDisclosureWindow
      .filter((row) => !isBrightRankingRow(row))
      .map((row) => ({
        symbol: row.symbol,
        name: row.name,
        filingDate: row.filing?.filingDate || "",
        reportDate: row.filing?.reportDate || "",
        metricScore: row.score,
        reason: `有财报数据，但分数低于亮眼阈值 ${RANKING_MIN_SCORE}，或未触发高景气/自定义条件`
      }))
  );
  const nextEarnings = await getNextNasdaqEarningsMap(
    ranked.map((row) => row.symbol),
    force,
    progress
  );
  for (const row of ranked) {
    row.nextEarnings =
      nextEarnings.bySymbol[row.symbol] ||
      emptyNextEarnings(
        "Nasdaq earnings calendar",
        `未来 ${NEXT_EARNINGS_LOOKAHEAD_DAYS} 天 Nasdaq 日历未找到下一次财报日期`
      );
  }
  await attachAnnouncementReactions(ranked, "us", force, progress);
  diagnostics.noPositiveScore = sortDiagnosticsByFilingDate(diagnostics.noPositiveScore);
  emitProgress(progress, "diagnostics", "整理覆盖与异常列表");
  diagnostics.counts = diagnosticsCounts(diagnostics);

  const payload = {
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    range,
    reportingFrame: frameInfo,
    analysisOptions: {
      analysisLimit: options.analysisLimit,
      reuseAnalysis: options.reuseAnalysis,
      order: "filingDateDescThenScore",
      disclosureLookbackDays: RANKING_DISCLOSURE_LOOKBACK_DAYS,
      minScore: RANKING_MIN_SCORE,
      secFrame: secFrameInfo,
      method: `recent ${RANKING_DISCLOSURE_LOOKBACK_DAYS}d disclosure window + SEC XBRL frames + SEC companyfacts JSON fallback + recent ${EARNINGS_RELEASE_LOOKBACK_DAYS}d 8-K/6-K earnings-release last resort + regex keyword scan`,
      usesLLM: false,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      customKeywordRules: options.customKeywordRules,
      focusCompanyQueries: options.focusCompanyQueries
    },
    source: {
      filings: "SEC EDGAR frames + companyfacts JSON + submissions; 8-K/6-K earnings-release exhibits only as numeric fallback",
      text: "SEC filing primary documents; regex/string keyword matching, no LLM",
      universe: `config/universe.json + Nasdaq earnings calendar for the recent ${RANKING_DISCLOSURE_LOOKBACK_DAYS}d disclosure window`,
      nextEarnings: "Nasdaq earnings calendar",
      priceReaction: "Nasdaq historical daily close"
    },
    nextEarningsStats: nextEarnings.stats,
    totals: {
      configured: universe.symbols.length,
      calendarSymbols: calendarUniverse.length,
      combinedUniverse: universeItems.length,
      scanned: symbols.length,
      candidates: candidates.length,
      analyzable: orderedCandidates.length,
      selectedForAnalysis: selectedCandidates.length,
      enriched: analysisCandidates.length,
      ranked: ranked.length,
      forced: ranked.filter((row) => row.forced).length,
      missingSymbols,
      errors,
      diagnostics: diagnostics.counts
    },
    diagnostics,
    rows: ranked
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

async function getFinancialLlmAnalysis(market, symbol, force = false, options = {}) {
  if (options.cacheOnly) {
    const cached = await readAnyFinancialAnalysisCache(market, symbol);
    return cached || {
      status: "missing",
      market,
      symbol: financialAnalysisCacheSymbol(symbol),
      message: "这只股票还没有离线 AI 分析缓存"
    };
  }
  const financials = await getFinancials(market, symbol, false);
  const profile = await getFinancialCompanyContext(financials);
  const externalContext = await supplementExternalAnalysisContext(
    financials,
    profile,
    externalAnalysisContext(financials, profile),
    force
  );
  const evidencePackage = await buildAnalysisEvidencePackage(financials, profile, force, externalContext);
  const context = buildFinancialAnalysisContext(financials, {
    profile,
    externalContext,
    evidencePackage
  });
  const inputHash = hashKey(JSON.stringify(stableAnalysisInputForHash(context)));
  const cacheName = financialAnalysisExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash);
  if (!force) {
    const cached = await readCache(cacheName, LLM_ANALYSIS_TTL);
    if (cached) {
      await writeCache(financialAnalysisLatestCacheName(market, symbol), cached);
      return { ...cached, cache: "hit", cacheMode: "exact" };
    }
    const legacyCacheName = financialAnalysisLegacyExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash);
    const legacyCached = await readCache(legacyCacheName, LLM_ANALYSIS_TTL);
    if (legacyCached) {
      await writeCache(cacheName, legacyCached);
      await writeCache(financialAnalysisLatestCacheName(market, symbol), legacyCached);
      return { ...legacyCached, cache: "hit", cacheMode: "legacy-exact" };
    }
  }
  const providerResult = await callConfiguredFinancialAnalysisProvider(context);
  if (providerResult.disabled) {
    return {
      status: "disabled",
      provider: ANALYSIS_PROVIDER,
      generatedAt: new Date().toISOString(),
      message: providerResult.message,
      setup: providerResult.setup
    };
  }
  const payload = {
    status: "ok",
    provider: providerResult.provider,
    model: providerResult.model,
    generatedAt: new Date().toISOString(),
    inputHash,
    market,
    symbol: financials.symbol,
    name: financials.name,
    latestPeriod: context.latestPeriod,
    periodType: context.periodType,
    source: financials.source,
    accuracyNotes: financials.accuracyNotes || [],
    evidencePackage,
    analysis: providerResult.analysis,
    cache: "fresh"
  };
  await writeCache(cacheName, payload);
  await writeCache(financialAnalysisLatestCacheName(market, symbol), payload);
  return payload;
}

async function getAshareRankings(force = false, options = parseRankingOptions(), progress = null) {
  const startedAt = Date.now();
  const range = recentDisclosureRange();
  const cacheName = `ashare-rankings-v${ASHARE_DATA_FILTER_VERSION}-${range.start}-${range.today}-${rankingOptionsFingerprint(options)}.json`;
  if (!force) {
    const cached = await readCache(cacheName, RANKING_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  emitProgress(progress, "ashare-filings", `读取 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天已披露财报：${range.start} 至 ${range.today}`);
  const rawRows = (
    await fetchEastmoneyPaged(
      "RPT_LICO_FN_CPD",
      {
        sortColumns: "NOTICE_DATE,SECURITY_CODE",
        sortTypes: "-1,1",
        filter: `(NOTICE_DATE>='${range.start}')(NOTICE_DATE<='${range.today}')`
      },
      force
    )
  ).filter(isAshareRow);
  emitProgress(progress, "ashare-forecasts", `读取 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天业绩预告`);
  const forecastRowsRaw = await fetchAshareForecastRowsForRange(range, force);
  emitProgress(progress, "ashare-forecast-notices", `补齐 A股业绩预告真实公告时间：${forecastRowsRaw.length} 条`);
  const forecastNoticeResult = await attachAshareForecastNotices(forecastRowsRaw, force);
  const forecastRows = forecastNoticeResult.rows.filter((row) => isAshareForecastInDisclosureRange(row, range));
  const actualRows = dedupeAshareActualRows(rawRows);
  const mergedCandidates = mergeAshareRankingCandidates(actualRows, forecastRows);
  const rows = mergedCandidates.candidates.map((candidate) => candidate.row);
  const manualRows = resolveAshareRowQueries(rows, options.focusCompanyQueries);
  emitProgress(progress, "ashare-quotes", `读取 A股市值和行业数据：${rows.length} 家`);
  const quoteMap = await fetchAshareQuotes(rows.map((row) => row.SECUCODE), force);
  emitProgress(progress, "ashare-score", `计算 A股亮眼评分：正式财报 ${actualRows.length} 条，业绩预告 ${forecastRows.length} 条`);
  const cashFlowLookups = await buildAshareCashFlowLookups(actualRows, options, force);
  const netIncomeQoqLookups = await buildAshareNetIncomeQoqLookups(mergedCandidates.candidates, force);
  const forecastRowsUsed = mergedCandidates.candidates
    .filter((candidate) => candidate.type === "forecast")
    .map((candidate) => candidate.row);
  const allRanked = mergedCandidates.candidates
    .map((candidate) => {
      const row = candidate.row;
      const code = ashareRowSymbol(row);
      const manual = manualRows.matches.get(code);
      if (candidate.type === "forecast") {
        return ashareForecastRowToRanking(
          row,
          quoteMap.get(code),
          options,
            row._performanceNotice || null,
          {
            forced: Boolean(manual),
            manualQueries: manual?.queries || []
          },
          ashareNetIncomeQoqMetric(code, ashareForecastReportDate(row), ashareForecastNetIncome(row), netIncomeQoqLookups)
        );
      }
      return ashareRowToRanking(
        row,
        quoteMap.get(code),
        options,
        ashareCashFlowMetricForRow(row, cashFlowLookups),
        {
          forced: Boolean(manual),
          manualQueries: manual?.queries || []
        },
        ashareNetIncomeQoqMetric(
          code,
          ashareDate(row.REPORTDATE || row.REPORT_DATE),
          row.PARENT_NETPROFIT,
          netIncomeQoqLookups,
          row.SJLHZ
        )
      );
    })
    .sort(compareRankingRows);
  const rankingSelection = selectDisplayRowsWithForced(allRanked, {
    limit: options.analysisLimit,
    displayFn: isBrightRankingRow,
    sortFn: sortRankingRows
  });
  const positive = rankingSelection.displayRows;
  const rankedMap = rankingSelection.selectedMap;
  const ranked = rankingSelection.selected;
  emitProgress(progress, "next-earnings", `按报告期分组读取 A股下次财报日期：${ranked.length} 家`);
  const nextAppointments = await getNextAshareAppointmentMapForRows(ranked, force);
  for (const row of ranked) {
    const nextReportInfo =
      row.sourceType === "forecast"
        ? { date: row.filing.reportDate, label: asharePeriodLabel(row.filing.reportDate) }
        : nextAshareReportInfo(row.filing.reportDate);
    row.nextEarnings =
      nextAppointments.bySymbol[row.symbol] ||
      emptyNextEarnings(
        "东方财富预约披露时间",
        `${nextReportInfo.label}预约披露时间暂未公布`
      );
    if (!row.nextEarnings.reportDate) {
      row.nextEarnings.reportDate = nextReportInfo.date;
      row.nextEarnings.label = nextReportInfo.label;
    }
  }
  const actualRanked = ranked.filter((row) => row.sourceType !== "forecast");
  emitProgress(progress, "ashare-notices", `匹配 A股财报 PDF 公告：${actualRanked.length} 家`);
  const noticeMap = await fetchAshareReportNoticeMap(actualRanked, force);
  for (const row of ranked) {
    if (row.sourceType === "forecast") continue;
    const notice = noticeMap.get(ashareNoticeKey(row));
    if (!notice) continue;
    row.filing.url = notice.pdfUrl;
    row.filing.noticePageUrl = notice.noticePageUrl;
    row.filing.primaryDocument = notice.title;
    row.filing.accessionNumber = notice.artCode;
  }
  const rankedForecastInputs = ranked
    .filter((row) => row.sourceType === "forecast")
    .map((row) => ({
      SECURITY_CODE: row.symbol,
      SECURITY_NAME_ABBR: row.name,
      SECUCODE: row.filing?.accessionNumber || `${row.symbol}.SZ`,
      NOTICE_DATE: row.filing?.filingDate || "",
      REPORT_DATE: row.filing?.reportDate || ""
    }));
  const performanceNoticeMap = await fetchAsharePerformanceNoticeMap(rankedForecastInputs, force);
  for (const row of ranked) {
    if (row.sourceType !== "forecast") continue;
    const notice = performanceNoticeMap.get(
      ashareForecastGroupKey({
        SECURITY_CODE: row.symbol,
        NOTICE_DATE: row.filing?.filingDate || "",
        REPORT_DATE: row.filing?.reportDate || ""
      })
    );
    if (!notice) continue;
    const disclosureTiming = ashareDisclosureTiming(notice.displayTime || "");
    row.filing.filingDate = notice.displayDate || row.filing.filingDate;
    row.filing.actualPublishTime = notice.displayTime || row.filing.actualPublishTime || "";
    row.filing.disclosureTiming = disclosureTiming;
    row.filing.url = notice.pdfUrl || notice.noticePageUrl || row.filing.url;
    row.filing.noticePageUrl = notice.noticePageUrl || row.filing.noticePageUrl || "";
    row.filing.primaryDocument = notice.title || row.filing.primaryDocument;
  }
  const textDiagnostics = {
    textDocsMissing: [],
    textScanFailures: []
  };
  emitProgress(progress, "text", `解析 A股财报 PDF 景气度信号：${ranked.length} 家`);
  await mapLimit(ranked, 3, async (row) => {
    const textSignals = await scanAsharePdfSignals(row, force, textDiagnostics, options);
    mergeTextSignalsIntoRankingRow(row, textSignals);
  });
  ranked.sort(compareRankingRows);
  await attachAnnouncementReactions(ranked, "cn", force, progress);
  const diagnostics = {
    version: 1,
    counts: {
      manualCompanyMissing: manualRows.missing.length,
      noPositiveScore: allRanked.length - positive.length,
      notEnrichedDueLimit: positive.filter((row) => !rankedMap.has(row.symbol) && !row.forced).length,
      marketDataMissing: rows.filter((row) => !quoteMap.has(ashareRowSymbol(row))).length,
      textDocsMissing: textDiagnostics.textDocsMissing.length,
      textScanFailures: textDiagnostics.textScanFailures.length,
      analysisCacheHits: 0,
      analysisCacheMisses: ranked.length,
      actualFilings: actualRows.length,
      forecastRows: forecastRows.length,
      forecastUsed: forecastRowsUsed.length,
      forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.length
    },
    manualCompanyMissing: manualRows.missing,
    textDocsMissing: textDiagnostics.textDocsMissing,
    textScanFailures: textDiagnostics.textScanFailures,
    forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.slice(0, 500).map((row) => ({
      symbol: row.SECURITY_CODE,
      name: row.SECURITY_NAME_ABBR || row.SECURITY_CODE,
      filingDate: ashareForecastNoticeDate(row),
      reportDate: ashareForecastReportDate(row),
      reason: "同公司同报告期已有正式财报，榜单使用正式财报覆盖业绩预告"
    })),
    marketDataMissing: rows
      .filter((row) => !quoteMap.has(ashareRowSymbol(row)))
      .slice(0, 500)
      .map((row) => ({
        symbol: row.SECURITY_CODE,
        name: row.SECURITY_NAME_ABBR || row.SECURITY_CODE,
        filingDate: ashareDate(row.NOTICE_DATE) || ashareForecastNoticeDate(row),
        reportDate: ashareDate(row.REPORTDATE || row.REPORT_DATE),
        reason: "东方财富估值数据未返回该公司，市值和行业可能缺失"
      })),
    noPositiveScore: allRanked
      .filter((row) => !isBrightRankingRow(row))
      .slice(0, 500)
      .map((row) => ({
        symbol: row.symbol,
        name: row.name,
        filingDate: row.filing.filingDate,
        reportDate: row.filing.reportDate,
        reason: row.forced
          ? "指定公司已强制展示；有财报数据但未触发亮眼条件"
          : `有财报数据，但分数低于亮眼阈值 ${RANKING_MIN_SCORE}，或未触发高景气/自定义条件`
      })),
    notEnrichedDueLimit: positive
      .filter((row) => !rankedMap.has(row.symbol) && !row.forced)
      .slice(0, 500)
      .map((row) => ({
        symbol: row.symbol,
        name: row.name,
        filingDate: row.filing.filingDate,
        reportDate: row.filing.reportDate,
        metricScore: row.score,
        reason: `超过本次分析数量 ${options.analysisLimit}，未展示在榜单中`
      }))
  };
  const payload = {
    market: "cn",
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    range,
    reportingFrame: { label: range.label, frame: `recent-${range.start}-${range.today}` },
    analysisOptions: {
      analysisLimit: options.analysisLimit,
      reuseAnalysis: options.reuseAnalysis,
      order: "filingDateDescThenScore",
      disclosureLookbackDays: RANKING_DISCLOSURE_LOOKBACK_DAYS,
      minScore: RANKING_MIN_SCORE,
      method: "东方财富最近披露财报结构化数据 + 业绩预告兜底 + 规则评分；同公司同报告期正式财报覆盖预告",
      usesLLM: false,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      customKeywordRules: options.customKeywordRules,
      focusCompanyQueries: options.focusCompanyQueries
    },
    source: {
      filings: "东方财富数据中心 RPT_LICO_FN_CPD + RPT_PUBLIC_OP_NEWPREDICT",
      text: "东方财富财报/业绩预告 PDF 正文；regex/string keyword matching，不调用大模型",
      universe: `东方财富 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天已披露财报和业绩预告数据`,
      nextEarnings: "东方财富 RPT_PUBLIC_BS_APPOIN 预约披露时间",
      priceReaction: "东方财富日 K 收盘价"
    },
    nextEarningsStats: nextAppointments.stats,
    totals: {
      configured: rows.length,
      scanned: rows.length,
      candidates: positive.length,
      analyzable: positive.length,
      selectedForAnalysis: ranked.length,
      enriched: ranked.length,
      ranked: ranked.length,
      forced: ranked.filter((row) => row.forced).length,
      actualFilings: actualRows.length,
      performanceForecasts: forecastRows.length,
      forecastUsed: forecastRowsUsed.length,
      forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.length,
      diagnostics: diagnostics.counts
    },
    diagnostics,
    rows: ranked
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = {
  PORT,
  SEC_USER_AGENT,
  parseRankingOptions,
  getRankings,
  getAshareRankings,
  getCompanyProfiles,
  getAshareCompanyProfiles,
  getFinancials,
  getFinancialLlmAnalysis,
  loadUniverse
};
