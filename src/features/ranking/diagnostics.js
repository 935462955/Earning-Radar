const { RANKING_DIAGNOSTICS_VERSION } = require("./constants");

function sortDiagnosticsByFilingDate(items) {
  return [...items].sort((a, b) => {
    const filingDiff = String(b.filingDate || "").localeCompare(String(a.filingDate || ""));
    if (filingDiff !== 0) return filingDiff;
    const calendarDiff = String(b.calendarDates?.[0] || "").localeCompare(
      String(a.calendarDates?.[0] || "")
    );
    if (calendarDiff !== 0) return calendarDiff;
    return String(a.symbol || "").localeCompare(String(b.symbol || ""));
  });
}

function createRankingDiagnostics() {
  return {
    version: RANKING_DIAGNOSTICS_VERSION,
    calendarFetchFailures: [],
    frameFetchFailures: [],
    frameConceptUnavailable: [],
    missingSymbols: [],
    manualCompanyMissing: [],
    noCurrentFrameFacts: [],
    noPositiveScore: [],
    todayReleasePending: [],
    notEnrichedDueLimit: [],
    enrichFailures: [],
    filingMissing: [],
    filteredByDisclosureWindow: [],
    textDocsMissing: [],
    textScanFailures: [],
    analysisCacheHits: 0,
    analysisCacheMisses: 0,
    counts: {}
  };
}

function candidateSummary(candidate, reason = "") {
  return {
    symbol: candidate.symbol,
    name: candidate.company?.name || candidate.name || candidate.symbol,
    cik: candidate.cik || candidate.company?.cik || "",
    sources: candidate.sources || [],
    calendarDates: candidate.calendarDates || [],
    metricScore: candidate.metricScore?.score ?? null,
    filingDate: candidate.filing?.filingDate || "",
    reportDate: candidate.filing?.reportDate || "",
    reasons: candidate.metricScore?.reasons || [],
    reason
  };
}

function diagnosticsCounts(diagnostics) {
  return {
    calendarFetchFailures: diagnostics.calendarFetchFailures.length,
    frameFetchFailures: diagnostics.frameFetchFailures.length,
    frameConceptUnavailable: diagnostics.frameConceptUnavailable.length,
    missingSymbols: diagnostics.missingSymbols.length,
    manualCompanyMissing: diagnostics.manualCompanyMissing.length,
    noCurrentFrameFacts: diagnostics.noCurrentFrameFacts.length,
    noPositiveScore: diagnostics.noPositiveScore.length,
    todayReleasePending: diagnostics.todayReleasePending.length,
    notEnrichedDueLimit: diagnostics.notEnrichedDueLimit.length,
    enrichFailures: diagnostics.enrichFailures.length,
    filingMissing: diagnostics.filingMissing.length,
    filteredByDisclosureWindow: diagnostics.filteredByDisclosureWindow.length,
    textDocsMissing: diagnostics.textDocsMissing.length,
    textScanFailures: diagnostics.textScanFailures.length,
    analysisCacheHits: diagnostics.analysisCacheHits,
    analysisCacheMisses: diagnostics.analysisCacheMisses
  };
}

function mergeDiagnostics(target, source = {}) {
  const listKeys = [
    "filingMissing",
    "textDocsMissing",
    "textScanFailures"
  ];
  for (const key of listKeys) {
    if (Array.isArray(source[key]) && source[key].length) {
      target[key].push(...source[key]);
    }
  }
}

function createCandidateDiagnosticsDelta() {
  return {
    filingMissing: [],
    textDocsMissing: [],
    textScanFailures: []
  };
}

module.exports = {
  sortDiagnosticsByFilingDate,
  createRankingDiagnostics,
  candidateSummary,
  diagnosticsCounts,
  mergeDiagnostics,
  createCandidateDiagnosticsDelta
};
