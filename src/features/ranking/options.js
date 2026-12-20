const { ENRICH_LIMIT } = require("../../config/serviceSettings");
const { hashKey } = require("../../core/cache");
const { clampNumber } = require("../../core/number");
const {
  RANKING_DIAGNOSTICS_VERSION,
  SIGNAL_PATTERN_VERSION
} = require("./constants");

function parseCustomKeywordRules(input = "") {
  return String(input)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((line) => {
      const [rawLabel, rawTerms] = line.includes(":")
        ? line.split(/:(.*)/s)
        : line.includes("|")
          ? line.split(/\|(.*)/s)
          : [line, line];
      const label = rawLabel.trim().slice(0, 40);
      const terms = String(rawTerms || rawLabel)
        .split(/[,，;；]/)
        .map((term) => term.trim())
        .filter(Boolean)
        .slice(0, 12);
      return { label, terms };
    })
    .filter((rule) => rule.label && rule.terms.length);
}

function parseCompanyQueries(input = "") {
  const queries = [];
  const push = (value) => {
    const normalized = String(value || "").replace(/\s+/g, " ").trim();
    if (normalized && !queries.includes(normalized)) queries.push(normalized);
  };
  for (const chunk of String(input || "").split(/[,，;；\n\r]+/)) {
    push(chunk);
    const tokens = chunk.trim().split(/\s+/).filter(Boolean);
    const looksLikeTickerList = tokens.length > 1 && tokens.every((token) => /^[A-Z0-9._-]{1,8}$/.test(token));
    if (looksLikeTickerList) {
      const tokenLikeQueries = tokens.filter((token) =>
        /^[A-Za-z0-9._-]{1,12}$/.test(token) || /[\u3400-\u9fff]/.test(token)
      );
      if (tokenLikeQueries.length === tokens.length) {
        tokenLikeQueries.forEach(push);
      }
    }
  }
  return queries.slice(0, 20);
}

function parseRankingOptions(params = new URLSearchParams()) {
  const customKeywordText = params.get("keywords") || "";
  const focusCompanyText = params.get("focus") || "";
  const includeCashFlow = params.get("cashFlow") === "1";
  const cashFlowThresholdPct = clampNumber(params.get("cashFlowThreshold"), 25, 0, 500);
  const analysisLimit = clampNumber(params.get("limit"), ENRICH_LIMIT, 1, 500);
  const requestedSortKey = params.get("sort") || "score";
  const sortKey = requestedSortKey === "filingDate" ? "filingDate" : "score";
  const sortDirection = params.get("direction") === "asc" ? "asc" : "desc";
  return {
    analysisLimit,
    sortKey,
    sortDirection,
    reuseAnalysis: params.get("reuse") !== "0",
    includeCashFlow,
    cashFlowThresholdPct,
    cashFlowThreshold: cashFlowThresholdPct / 100,
    customKeywordText,
    customKeywordRules: parseCustomKeywordRules(customKeywordText),
    focusCompanyText,
    focusCompanyQueries: parseCompanyQueries(focusCompanyText)
  };
}

function rankingOptionsFingerprint(options) {
  return hashKey(
    JSON.stringify({
      analysisLimit: options.analysisLimit,
      sortKey: options.sortKey,
      sortDirection: options.sortDirection,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      customKeywordRules: options.customKeywordRules,
      focusCompanyQueries: options.focusCompanyQueries,
      diagnosticsVersion: RANKING_DIAGNOSTICS_VERSION,
      signalPatternVersion: SIGNAL_PATTERN_VERSION
    })
  );
}

module.exports = {
  parseCustomKeywordRules,
  parseCompanyQueries,
  parseRankingOptions,
  rankingOptionsFingerprint
};
