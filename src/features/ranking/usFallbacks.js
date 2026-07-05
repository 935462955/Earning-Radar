const { EARNINGS_RELEASE_LOOKBACK_DAYS } = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { latestDate } = require("../../core/date");
const { emitProgress } = require("../../core/progress");
const {
  buildCompanyfactsCandidate,
  buildEarningsReleaseCandidate,
  hasCurrentStructuredFacts
} = require("./usCandidates");

async function scanCompanyfactsFallbackCandidates({
  universeItems,
  tickerMap,
  symbolsWithCurrentJsonFacts,
  releaseFallbackStart,
  force,
  options,
  diagnostics,
  progress
}) {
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
  const companyfactsSymbolsWithFacts = new Set(
    companyfactsCandidates
      .filter((candidate) => hasCurrentStructuredFacts(candidate.rawMetrics, options))
      .map((candidate) => candidate.symbol)
  );
  return {
    structuredFallbackUniverseItems,
    companyfactsCandidates,
    companyfactsSymbolsWithFacts
  };
}

async function scanEarningsReleaseFallbackCandidates({
  structuredFallbackUniverseItems,
  tickerMap,
  symbolsWithCurrentJsonFacts,
  range,
  releaseFallbackStart,
  force,
  options,
  diagnostics,
  progress
}) {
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
  return {
    releaseCandidates,
    releaseSymbols: new Set(releaseCandidates.map((candidate) => candidate.symbol))
  };
}

module.exports = {
  scanCompanyfactsFallbackCandidates,
  scanEarningsReleaseFallbackCandidates
};
