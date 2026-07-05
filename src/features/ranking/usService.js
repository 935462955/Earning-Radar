const {
  RANKING_TTL,
  NEXT_EARNINGS_LOOKAHEAD_DAYS,
  RANKING_DISCLOSURE_LOOKBACK_DAYS,
  EARNINGS_RELEASE_LOOKBACK_DAYS,
  RANKING_MIN_SCORE
} = require("../../config/serviceSettings");
const {
  getNextNasdaqEarningsMap
} = require("../calendar/us");
const { emptyNextEarnings } = require("../calendar/shared");
const {
  RANKING_DIAGNOSTICS_VERSION
} = require("./constants");
const {
  sortCandidatesByDisclosureTime,
  isBrightRankingRow
} = require("./candidates");
const {
  compareRankingRows
} = require("./rows");
const {
  selectLimitedItems
} = require("./selection");
const {
  sortDiagnosticsByFilingDate,
  createRankingDiagnostics,
  candidateSummary,
  diagnosticsCounts
} = require("./diagnostics");
const {
  parseRankingOptions,
  rankingOptionsFingerprint
} = require("./options");
const {
  recentDisclosureRange,
  reportingFrame
} = require("./ranges");
const {
  attachAnnouncementReactions
} = require("./reactions");
const { getFocusedUsRankings } = require("./usFocused");
const {
  buildUsRankingUniverse,
  scanUsFrameCandidates
} = require("./usUniverse");
const {
  resolveCandidateFiling,
  buildEarningsReleaseCandidate,
  enrichFrameCandidateWithCache,
  hasCurrentStructuredFacts,
  buildCompanyfactsCandidate
} = require("./usCandidates");
const {
  inDateRange
} = require("../us/filings");
const {
  loadFrameMetrics
} = require("../us/frameMetrics");
const { mapLimit } = require("../../core/async");
const { readCache, writeCache } = require("../../core/cache");
const { toDateOnly, parseDate, addDays, latestDate } = require("../../core/date");
const { emitProgress } = require("../../core/progress");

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
  const {
    universe,
    calendarUniverse,
    tickerMap,
    universeMap,
    universeItems,
    symbols,
    missingSymbols
  } = await buildUsRankingUniverse({ range, force, options, diagnostics, progress });
  emitProgress(progress, "frames", `读取 SEC frames 指标：${secFrameInfo.frame} / ${secFrameInfo.priorFrame}`);
  const frameMaps = await loadFrameMetrics(secFrameInfo, force, diagnostics);
  const frameScan = scanUsFrameCandidates({
    symbols,
    tickerMap,
    universeMap,
    frameMaps,
    secFrameInfo,
    options,
    diagnostics,
    progress
  });
  const candidates = frameScan.candidates;
  const symbolsWithCurrentJsonFacts = frameScan.symbolsWithCurrentJsonFacts;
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

module.exports = {
  getRankings
};
