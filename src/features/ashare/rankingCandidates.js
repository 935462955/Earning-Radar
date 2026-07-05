const { sourceSet } = require("../../core/collections");
const { ashareDate } = require("../../core/date");
const { normalizedSearchText } = require("../universe");
const {
  ashareForecastDisclosureDate,
  ashareForecastReportDate
} = require("./reporting");

function ashareRowSymbol(row) {
  return String(row?.SECURITY_CODE || "").slice(0, 6);
}

function resolveAshareRowQueries(rows, queries = []) {
  const matches = new Map();
  const missing = [];
  for (const query of queries) {
    const codeMatch = String(query).match(/\d{6}/);
    const code = codeMatch?.[0] || "";
    const normalizedQuery = normalizedSearchText(query);
    const match =
      (code ? rows.find((row) => ashareRowSymbol(row) === code) : null) ||
      rows.find((row) => normalizedSearchText(row.SECURITY_NAME_ABBR) === normalizedQuery) ||
      rows.find((row) => normalizedSearchText(row.SECURITY_NAME_ABBR).startsWith(normalizedQuery)) ||
      (normalizedQuery.length >= 2
        ? rows.find((row) => normalizedSearchText(row.SECURITY_NAME_ABBR).includes(normalizedQuery))
        : null);
    if (!match) {
      missing.push({
        query,
        reason: "指定公司未在最近披露窗口的 A股财报或业绩预告记录中匹配到"
      });
      continue;
    }
    const symbol = ashareRowSymbol(match);
    const existing = matches.get(symbol) || { row: match, queries: [] };
    existing.queries = sourceSet(...existing.queries, query);
    matches.set(symbol, existing);
  }
  return { matches, missing };
}

function ashareCandidateSymbol(candidate) {
  return ashareRowSymbol(candidate?.row);
}

function ashareCandidateFilingDate(candidate) {
  return candidate?.type === "forecast"
    ? ashareForecastDisclosureDate(candidate.row)
    : ashareDate(candidate?.row?.NOTICE_DATE);
}

function ashareCandidateReportDate(candidate) {
  return candidate?.type === "forecast"
    ? ashareForecastReportDate(candidate.row)
    : ashareDate(candidate?.row?.REPORTDATE || candidate?.row?.REPORT_DATE);
}

function compareAshareCandidates(a, b) {
  const filingDiff = String(ashareCandidateFilingDate(b)).localeCompare(String(ashareCandidateFilingDate(a)));
  if (filingDiff !== 0) return filingDiff;
  const reportDiff = String(ashareCandidateReportDate(b)).localeCompare(String(ashareCandidateReportDate(a)));
  if (reportDiff !== 0) return reportDiff;
  const sourceDiff = (a.type === "actual" ? 0 : 1) - (b.type === "actual" ? 0 : 1);
  if (sourceDiff !== 0) return sourceDiff;
  return ashareCandidateSymbol(a).localeCompare(ashareCandidateSymbol(b));
}

function compareAshareActualRows(a, b) {
  const filingDiff = String(ashareDate(b?.NOTICE_DATE)).localeCompare(ashareDate(a?.NOTICE_DATE));
  if (filingDiff !== 0) return filingDiff;
  return ashareRowSymbol(a).localeCompare(ashareRowSymbol(b));
}

function dedupeAshareActualRows(rows = []) {
  const deduped = new Map();
  for (const row of rows) {
    const key = row.SECUCODE || `${row.SECURITY_CODE}.SZ`;
    const existing = deduped.get(key);
    const dateDiff = String(ashareDate(row.NOTICE_DATE)).localeCompare(ashareDate(existing?.NOTICE_DATE));
    const periodDiff = String(row.REPORTDATE || "").localeCompare(String(existing?.REPORTDATE || ""));
    if (!existing || dateDiff > 0 || (dateDiff === 0 && periodDiff > 0)) {
      deduped.set(key, row);
    }
  }
  return [...deduped.values()].sort(compareAshareActualRows);
}

function mergeAshareRankingCandidates(actualRows = [], forecastRows = []) {
  const actualPeriodKeys = new Set(
    actualRows.map((row) => `${ashareRowSymbol(row)}:${ashareDate(row.REPORTDATE || row.REPORT_DATE)}`)
  );
  const forecastCandidates = [];
  const forecastCoveredByReport = [];
  for (const row of forecastRows) {
    const key = `${ashareRowSymbol(row)}:${ashareForecastReportDate(row)}`;
    if (actualPeriodKeys.has(key)) {
      forecastCoveredByReport.push(row);
      continue;
    }
    forecastCandidates.push({ type: "forecast", row });
  }
  const byCompany = new Map();
  for (const candidate of [
    ...actualRows.map((row) => ({ type: "actual", row })),
    ...forecastCandidates
  ]) {
    const symbol = ashareCandidateSymbol(candidate);
    if (!symbol) continue;
    const existing = byCompany.get(symbol);
    if (!existing || compareAshareCandidates(candidate, existing) < 0) {
      byCompany.set(symbol, candidate);
    }
  }
  return {
    candidates: [...byCompany.values()].sort(compareAshareCandidates),
    forecastCoveredByReport
  };
}

module.exports = {
  ashareRowSymbol,
  resolveAshareRowQueries,
  ashareCandidateSymbol,
  ashareCandidateFilingDate,
  ashareCandidateReportDate,
  compareAshareCandidates,
  compareAshareActualRows,
  dedupeAshareActualRows,
  mergeAshareRankingCandidates
};
