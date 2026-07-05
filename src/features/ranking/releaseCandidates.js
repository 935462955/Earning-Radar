const { hashKey } = require("../../core/cache");
const { sourceSet } = require("../../core/collections");
const { normalizeTicker } = require("../../core/symbols");
const { RELEASE_CANDIDATE_CACHE_VERSION } = require("./constants");
const { scoreMetrics } = require("./scoring");

function releaseCandidateCacheName(symbol, range, releaseFilings = [], formalFiling = null) {
  const signature = hashKey(
    JSON.stringify({
      releaseAccessions: releaseFilings.slice(0, 6).map((filing) => ({
        accessionNumber: filing.accessionNumber,
        filingDate: filing.filingDate,
        primaryDocument: filing.primaryDocument
      })),
      formalFiling: formalFiling
        ? {
            accessionNumber: formalFiling.accessionNumber,
            filingDate: formalFiling.filingDate,
            primaryDocument: formalFiling.primaryDocument
          }
        : null
    })
  );
  return `release-candidate-v${RELEASE_CANDIDATE_CACHE_VERSION}-${range.start}-${range.end}-${normalizeTicker(symbol)}-${signature}.json`;
}

function hydrateEarningsReleaseCandidate(cached, universeItem, company, options) {
  if (!cached?.rawMetrics || !cached?.filing) return null;
  const metricScore = scoreMetrics(cached.rawMetrics, options);
  if (metricScore.score <= 0 && !universeItem?.forced) return null;
  return {
    symbol: universeItem.symbol,
    company,
    cik: company.cik,
    sources: sourceSet(...(universeItem.sources || []), "earnings-release"),
    calendarDates: universeItem.calendarDates || [],
    forced: universeItem.forced || false,
    manualQueries: universeItem.manualQueries || [],
    rawMetrics: cached.rawMetrics,
    metricScore,
    accessions: cached.accessions || [cached.filing.accessionNumber].filter(Boolean),
    filings: [],
    filing: cached.filing,
    submissionsName: cached.submissionsName || company.name,
    releaseSource: cached.releaseSource || "SEC 8-K/6-K earnings release",
    releaseFiling: cached.releaseFiling || null,
    releaseCache: "hit"
  };
}

module.exports = {
  releaseCandidateCacheName,
  hydrateEarningsReleaseCandidate
};
