const { NEXT_EARNINGS_TTL } = require("../../config/serviceSettings");
const { fetchEastmoneyPagedWithStats } = require("../../clients/eastmoney");
const { readCache, writeCache } = require("../../core/cache");
const { ashareDate } = require("../../core/date");
const { isAshareRow } = require("./filters");
const {
  nextAshareReportInfo,
  previousSequentialAshareReportDate,
  ashareAppointmentDate
} = require("./reporting");

async function getNextAshareAppointmentMap(symbols, currentReportDate, force = false) {
  const normalizedSymbols = [
    ...new Set((symbols || []).map((symbol) => String(symbol || "").replace(/\D/g, "").slice(0, 6)).filter(Boolean))
  ].sort();
  const nextReport = nextAshareReportInfo(currentReportDate);
  const cacheName = `ashare-next-appointments-v1-${nextReport.date}.json`;
  if (!force) {
    const cached = await readCache(cacheName, NEXT_EARNINGS_TTL);
    if (cached) {
      return {
        ...cached,
        cache: "hit",
        stats: {
          ...(cached.stats || {}),
          apiCalls: 0,
          cachedApiCalls: cached.stats?.apiCalls || 0
        }
      };
    }
  }

  const result = await fetchEastmoneyPagedWithStats(
    "RPT_PUBLIC_BS_APPOIN",
    {
      pageSize: "500",
      sortColumns: "FIRST_APPOINT_DATE,SECURITY_CODE",
      sortTypes: "1,1",
      filter: `(REPORT_DATE='${nextReport.date}')`
    },
    force,
    NEXT_EARNINGS_TTL
  );
  const wanted = new Set(normalizedSymbols);
  const bySymbol = {};
  for (const row of result.rows.filter(isAshareRow)) {
    const symbol = String(row.SECURITY_CODE || "").slice(0, 6);
    if (!symbol || (wanted.size && !wanted.has(symbol))) continue;
    const date = ashareAppointmentDate(row);
    bySymbol[symbol] = {
      date,
      reportDate: ashareDate(row.REPORT_DATE),
      label: row.REPORT_TYPE_NAME || nextReport.label,
      firstAppointmentDate: ashareDate(row.FIRST_APPOINT_DATE),
      firstChangeDate: ashareDate(row.FIRST_CHANGE_DATE),
      secondChangeDate: ashareDate(row.SECOND_CHANGE_DATE),
      thirdChangeDate: ashareDate(row.THIRD_CHANGE_DATE),
      actualPublishDate: ashareDate(row.ACTUAL_PUBLISH_DATE),
      source: "东方财富预约披露时间",
      status: row.IS_PUBLISH === "1" ? "published" : "scheduled",
      url: `https://data.eastmoney.com/bbsj/yysj/${symbol}.html`
    };
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    reportDate: nextReport.date,
    label: nextReport.label,
    bySymbol,
    missing: normalizedSymbols.filter((symbol) => !bySymbol[symbol]),
    stats: {
      source: "东方财富 RPT_PUBLIC_BS_APPOIN",
      method: "next report appointment table",
      reportDate: nextReport.date,
      reportLabel: nextReport.label,
      apiCalls: result.apiCalls,
      pages: result.pages,
      totalRows: result.rows.length,
      requestedSymbols: normalizedSymbols.length,
      matchedSymbols: Object.keys(bySymbol).length
    }
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

function nextAppointmentBaseReportDateForRankingRow(row) {
  if (row?.sourceType === "forecast") {
    return previousSequentialAshareReportDate(row.filing?.reportDate);
  }
  return row?.filing?.reportDate || "";
}

async function getNextAshareAppointmentMapForRows(rows = [], force = false) {
  const groups = new Map();
  for (const row of rows) {
    const reportDate =
      nextAppointmentBaseReportDateForRankingRow(row) ||
      row?.filing?.reportDate ||
      row?.REPORTDATE ||
      row?.REPORT_DATE ||
      "";
    const symbol = String(row?.symbol || row?.SECURITY_CODE || "").slice(0, 6);
    if (!reportDate || !symbol) continue;
    if (!groups.has(reportDate)) groups.set(reportDate, []);
    groups.get(reportDate).push(symbol);
  }
  const bySymbol = {};
  const missing = [];
  const stats = {
    source: "东方财富 RPT_PUBLIC_BS_APPOIN",
    method: "next report appointment table grouped by each row report period",
    apiCalls: 0,
    cachedApiCalls: 0,
    pages: 0,
    requestedSymbols: 0,
    matchedSymbols: 0,
    groups: []
  };
  for (const [reportDate, symbols] of groups) {
    const result = await getNextAshareAppointmentMap(symbols, reportDate, force);
    Object.assign(bySymbol, result.bySymbol || {});
    missing.push(...(result.missing || []));
    const groupStats = result.stats || {};
    stats.apiCalls += Number(groupStats.apiCalls || 0);
    stats.cachedApiCalls += Number(groupStats.cachedApiCalls || 0);
    stats.pages += Number(groupStats.pages || 0);
    stats.requestedSymbols += Number(groupStats.requestedSymbols || symbols.length || 0);
    stats.matchedSymbols += Number(groupStats.matchedSymbols || Object.keys(result.bySymbol || {}).length);
    stats.groups.push({
      reportDate,
      reportLabel: groupStats.reportLabel || nextAshareReportInfo(reportDate).label,
      requestedSymbols: groupStats.requestedSymbols || symbols.length || 0,
      matchedSymbols: groupStats.matchedSymbols || Object.keys(result.bySymbol || {}).length,
      apiCalls: groupStats.apiCalls || 0
    });
  }
  return { bySymbol, missing: [...new Set(missing)], stats };
}

module.exports = {
  getNextAshareAppointmentMap,
  getNextAshareAppointmentMapForRows,
  nextAppointmentBaseReportDateForRankingRow
};
