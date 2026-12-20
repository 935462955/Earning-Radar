const { RANKING_MIN_SCORE } = require("../../config/serviceSettings");
const { hashKey } = require("../../core/cache");
const {
  RANKING_DIAGNOSTICS_VERSION,
  SIGNAL_PATTERN_VERSION
} = require("./constants");

function candidateDisclosureTime(candidate) {
  const time = Date.parse(`${candidate.filing?.filingDate || ""}T00:00:00Z`);
  if (!Number.isNaN(time)) return time;
  const calendarTimes = (candidate.calendarDates || [])
    .map((date) => Date.parse(`${date}T00:00:00Z`))
    .filter((value) => !Number.isNaN(value));
  if (calendarTimes.length) return Math.max(...calendarTimes);
  const reportTime = Date.parse(`${candidate.rawMetrics?.revenue?.current?.end || candidate.rawMetrics?.netIncome?.current?.end || ""}T00:00:00Z`);
  return Number.isNaN(reportTime) ? 0 : reportTime;
}

function sortCandidatesByDisclosureTime(candidates) {
  return [...candidates].sort((a, b) => {
    const timeDiff = candidateDisclosureTime(b) - candidateDisclosureTime(a);
    if (timeDiff !== 0) return timeDiff;
    const releaseDiff = Number(Boolean(b.releaseSource)) - Number(Boolean(a.releaseSource));
    if (releaseDiff !== 0) return releaseDiff;
    const filingDiff = Number(Boolean(b.filing?.filingDate)) - Number(Boolean(a.filing?.filingDate));
    if (filingDiff !== 0) return filingDiff;
    if (b.metricScore.score !== a.metricScore.score) return b.metricScore.score - a.metricScore.score;
    return a.symbol.localeCompare(b.symbol);
  });
}

function hasPositiveNetIncome(row) {
  const metric = row?.metrics?.netIncome || row?.rawMetrics?.netIncome || row?.netIncome;
  const value = Number(metric?.current?.value ?? metric?.current?.val);
  return Number.isFinite(value) && value > 0;
}

function hasKnownNonPositiveNetIncome(row) {
  const metric = row?.metrics?.netIncome || row?.rawMetrics?.netIncome || row?.netIncome;
  const rawValue = metric?.current?.value ?? metric?.current?.val;
  if (rawValue == null || rawValue === "") return false;
  const value = Number(rawValue);
  return Number.isFinite(value) && value <= 0;
}

function isBrightRankingRow(row) {
  const qualityScore = Number(row?.baseScore ?? row?.score ?? 0);
  if (row?.forced) return true;
  if (!hasPositiveNetIncome(row) || hasKnownNonPositiveNetIncome(row)) return false;
  return qualityScore >= RANKING_MIN_SCORE;
}

function analysisCacheName(candidate, range, frameInfo, options) {
  const key = hashKey(
    JSON.stringify({
      symbol: candidate.symbol,
      cik: candidate.cik,
      forced: candidate.forced || false,
      manualQueries: candidate.manualQueries || [],
      frame: frameInfo.frame,
      rangeStart: range.start,
      rangeEnd: range.end,
      accessions: candidate.accessions,
      filing: candidate.filing
        ? {
            accessionNumber: candidate.filing.accessionNumber,
            filingDate: candidate.filing.filingDate,
            primaryDocument: candidate.filing.primaryDocument
          }
        : null,
      metricScore: candidate.metricScore,
      customKeywordRules: options.customKeywordRules,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      signalPatternVersion: SIGNAL_PATTERN_VERSION,
      diagnosticsVersion: RANKING_DIAGNOSTICS_VERSION
    })
  );
  return `analysis-${frameInfo.frame}-${candidate.symbol}-${key}.json`;
}

module.exports = {
  candidateDisclosureTime,
  sortCandidatesByDisclosureTime,
  hasPositiveNetIncome,
  isBrightRankingRow,
  analysisCacheName
};
