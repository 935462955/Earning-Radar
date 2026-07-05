import { $ } from "../../core/dom.js";

export function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCompanyFilters(value = "") {
  const filters = [];
  const push = (text) => {
    const normalized = normalizeSearchText(text);
    if (normalized && !filters.includes(normalized)) filters.push(normalized);
  };
  String(value || "")
    .split(/[,，;；\n\r]+/)
    .forEach((chunk) => {
      push(chunk);
      const tokens = chunk.trim().split(/\s+/).filter(Boolean);
      const looksLikeTickerList = tokens.length > 1 && tokens.every((token) => /^[A-Z0-9._-]{1,8}$/.test(token));
      if (looksLikeTickerList) tokens.forEach(push);
    });
  return filters;
}

function rowMatchesCompanyFilter(row, filters) {
  if (!filters.length) return true;
  const haystack = normalizeSearchText(
    [
      row.symbol,
      row.name,
      row.exchange,
      ...(row.manualQueries || []),
      ...(row.reasons || []),
      ...(row.signals || []).map((signal) => signal.label)
    ].join(" ")
  );
  return filters.some((filter) => haystack.includes(filter));
}

export function filteredRankingRows(rows) {
  const filters = parseCompanyFilters($("#focus-companies")?.value || "");
  return {
    filters,
    rows: filters.length ? rows.filter((row) => rowMatchesCompanyFilter(row, filters)) : rows
  };
}

