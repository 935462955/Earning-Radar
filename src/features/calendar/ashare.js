const { CALENDAR_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, eastmoneyDataUrl, fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { readCache, writeCache } = require("../../core/cache");
const { toDateOnly, parseDate, addDays, ashareDate } = require("../../core/date");
const { isAshareRow } = require("../ashare/filters");
const {
  ashareMarketCapDisplay,
  ashareStockUrl,
  ashareReportUrl,
  fetchAshareQuotes
} = require("../ashare/market");
const {
  asharePeriodLabel,
  ashareAppointmentDate,
  ashareForecastNoticeDate,
  ashareForecastReportDate,
  ashareForecastGroupKey,
  groupAshareForecastRows
} = require("../ashare/reporting");
const {
  ashareNoticeKey,
  fetchAshareReportNoticeMap
} = require("../ashare/reportNotices");
const { fetchAsharePerformanceNoticeMap } = require("../ashare/forecastData");

const ASHARE_CALENDAR_VERSION = 4;

async function defaultAshareCalendarMonth(force = false) {
  const today = toDateOnly(new Date());
  const url = eastmoneyDataUrl("RPT_PUBLIC_BS_APPOIN", {
    pageSize: "20",
    sortColumns: "APPOINT_PUBLISH_DATE,SECURITY_CODE",
    sortTypes: "1,1",
    filter: `(APPOINT_PUBLISH_DATE>='${today}')`
  });
  try {
    const payload = await cachedEastmoneyJson(url, force, CALENDAR_TTL);
    const rows = (payload?.result?.data || []).filter(isAshareRow);
    const firstDate = rows.map(ashareAppointmentDate).find(Boolean);
    if (firstDate) return firstDate.slice(0, 7);
  } catch {
    // Fall back to the current month.
  }
  return today.slice(0, 7);
}

async function getAshareCalendar(month, force = false) {
  const normalizedMonth = month || await defaultAshareCalendarMonth(force);
  const cacheName = `ashare-calendar-v${ASHARE_CALENDAR_VERSION}-${normalizedMonth}.json`;
  if (!force) {
    const cached = await readCache(cacheName, CALENDAR_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  const startedAt = Date.now();
  const start = `${normalizedMonth}-01`;
  const [year, monthIndex] = normalizedMonth.split("-").map(Number);
  const end = toDateOnly(new Date(Date.UTC(year, monthIndex, 0)));
  const endPlusOne = toDateOnly(addDays(parseDate(end), 1));
  const appointmentRowsRaw = (
    await fetchEastmoneyPaged(
      "RPT_PUBLIC_BS_APPOIN",
      {
        sortColumns: "APPOINT_PUBLISH_DATE,SECURITY_CODE",
        sortTypes: "1,1",
        filter: `(APPOINT_PUBLISH_DATE>='${start}')(APPOINT_PUBLISH_DATE<='${end}')`
      },
      force
    )
  ).filter(isAshareRow);
  const forecastRowsRaw = (
    await fetchEastmoneyPaged(
      "RPT_PUBLIC_OP_NEWPREDICT",
      {
        sortColumns: "NOTICE_DATE,SECURITY_CODE",
        sortTypes: "1,1",
        filter: `(NOTICE_DATE>='${start}')(NOTICE_DATE<='${endPlusOne}')`
      },
      force
    )
  )
    .filter(isAshareRow)
    .filter((row) => row.IS_LATEST !== "F");
  const calendarRowsByCompany = new Map();
  for (const row of appointmentRowsRaw) {
    const date = ashareAppointmentDate(row);
    if (!date) continue;
    const key = `${date}:${row.SECUCODE}`;
    const existing = calendarRowsByCompany.get(key);
    if (!existing || String(row.REPORT_DATE || "").localeCompare(String(existing.REPORT_DATE || "")) > 0) {
      calendarRowsByCompany.set(key, row);
    }
  }
  const rows = [...calendarRowsByCompany.values()];
  const forecastRows = groupAshareForecastRows(forecastRowsRaw);
  const allSecucodes = [...new Set([...rows, ...forecastRows].map((row) => row.SECUCODE).filter(Boolean))];
  const quoteMap = await fetchAshareQuotes(allSecucodes, force);
  const publishedRows = rows.filter((row) => row.IS_PUBLISH === "1" || ashareDate(row.ACTUAL_PUBLISH_DATE));
  const noticeMap = await fetchAshareReportNoticeMap(publishedRows, force);
  const forecastNoticeMap = await fetchAsharePerformanceNoticeMap(forecastRows, force);
  const byDate = {};
  for (const row of rows) {
    const date = ashareAppointmentDate(row);
    const quote = quoteMap.get(row.SECURITY_CODE) || {};
    const secucode = row.SECUCODE;
    const notice = noticeMap.get(ashareNoticeKey(row));
    const status = row.IS_PUBLISH === "1" ? "已披露" : "待定";
    const event = {
      date,
      symbol: row.SECURITY_CODE,
      name: row.SECURITY_NAME_ABBR || quote.name || row.SECURITY_CODE,
      marketCap: ashareMarketCapDisplay(quote.marketCap),
      marketCapCurrency: "¥",
      time: "time-not-supplied",
      fiscalQuarterEnding: row.REPORT_TYPE_NAME || asharePeriodLabel(row.REPORT_DATE),
      metricLabel: `EPS ${row.BASIC_EPS ?? "--"}`,
      epsForecast: row.BASIC_EPS ?? "",
      noOfEsts: "",
      lastYearRptDt: "",
      lastYearEPS: "",
      industry: quote.industry || row.BOARD_NAME || row.PUBLISHNAME || "",
      stockUrl: ashareStockUrl(secucode),
      nasdaqUrl: notice?.pdfUrl || ashareReportUrl(secucode),
      reportNoticeUrl: notice?.noticePageUrl || "",
      reportTitle: notice?.title || "",
      reportDate: ashareDate(row.REPORT_DATE),
      firstAppointmentDate: ashareDate(row.FIRST_APPOINT_DATE),
      firstChangeDate: ashareDate(row.FIRST_CHANGE_DATE),
      secondChangeDate: ashareDate(row.SECOND_CHANGE_DATE),
      thirdChangeDate: ashareDate(row.THIRD_CHANGE_DATE),
      actualPublishDate: ashareDate(row.ACTUAL_PUBLISH_DATE),
      status,
      calendarLabel: notice ? "财报PDF" : "预约页"
    };
    if (!byDate[date]) byDate[date] = [];
    byDate[date].push(event);
  }
  for (const row of forecastRows) {
    const forecastKey = ashareForecastGroupKey(row);
    const notice = forecastNoticeMap.get(forecastKey);
    const date = notice?.displayDate || ashareForecastNoticeDate(row);
    if (!date || date < start || date > end) continue;
    const quote = quoteMap.get(row.SECURITY_CODE) || {};
    const secucode = row.SECUCODE;
    const predictType = row.PREDICT_TYPE || "业绩预告";
    const changeText =
      Number.isFinite(Number(row.ADD_AMP_LOWER)) && Number.isFinite(Number(row.ADD_AMP_UPPER))
        ? `同比 ${Number(row.ADD_AMP_LOWER).toFixed(1)}% 至 ${Number(row.ADD_AMP_UPPER).toFixed(1)}%`
        : "";
    const event = {
      date,
      symbol: row.SECURITY_CODE,
      name: row.SECURITY_NAME_ABBR || quote.name || row.SECURITY_CODE,
      marketCap: ashareMarketCapDisplay(quote.marketCap),
      marketCapCurrency: "¥",
      time: notice?.displayTime ? String(notice.displayTime).slice(11, 16) : "time-not-supplied",
      fiscalQuarterEnding: `${asharePeriodLabel(ashareForecastReportDate(row))}业绩预告`,
      metricLabel: [predictType, changeText].filter(Boolean).join(" · "),
      epsForecast: "",
      noOfEsts: "",
      lastYearRptDt: "",
      lastYearEPS: "",
      industry: quote.industry || row.TRADE_MARKET || "",
      stockUrl: ashareStockUrl(secucode),
      nasdaqUrl: notice?.pdfUrl || notice?.noticePageUrl || ashareReportUrl(secucode),
      reportNoticeUrl: notice?.noticePageUrl || "",
      reportTitle: notice?.title || `${row.SECURITY_NAME_ABBR || row.SECURITY_CODE}业绩预告`,
      reportDate: ashareForecastReportDate(row),
      actualPublishDate: notice?.displayDate || ashareForecastNoticeDate(row),
      status: "业绩预告",
      calendarLabel: notice?.pdfUrl ? "业绩预告" : "预告页",
      eventType: "performanceForecast",
      eventTypeLabel: "业绩预告",
      eventSummary: row.PREDICT_CONTENT || "",
      eventReason: row.CHANGE_REASON_EXPLAIN || ""
    };
    if (!byDate[date]) byDate[date] = [];
    byDate[date].push(event);
  }
  for (const events of Object.values(byDate)) {
    events.sort((a, b) => Number(String(b.marketCap).replace(/[^0-9.-]/g, "")) - Number(String(a.marketCap).replace(/[^0-9.-]/g, "")));
  }
  const totalEvents = Object.values(byDate).reduce((sum, events) => sum + events.length, 0);
  const payload = {
    market: "cn",
    month: normalizedMonth,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    source: "东方财富预约披露时间 + 业绩预告",
    eventSources: {
      appointments: "东方财富 RPT_PUBLIC_BS_APPOIN",
      performanceForecasts: "东方财富 RPT_PUBLIC_OP_NEWPREDICT + 公告 display_time"
    },
    totalEvents,
    byDate
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = {
  ASHARE_CALENDAR_VERSION,
  defaultAshareCalendarMonth,
  getAshareCalendar
};
