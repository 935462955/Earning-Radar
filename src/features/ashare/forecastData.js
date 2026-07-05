const { CALENDAR_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, eastmoneyAnnouncementUrl, fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { mapLimit } = require("../../core/async");
const { toDateOnly, parseDate, addDays, ashareDate } = require("../../core/date");
const { ashareReportPdfUrl, ashareNoticePageUrl } = require("./market");
const { isAshareRow } = require("./filters");
const {
  ashareForecastNoticeDate,
  ashareForecastReportDate,
  ashareForecastGroupKey,
  groupAshareForecastRows
} = require("./reporting");

async function fetchAshareForecastRowsForRange(range, force = false) {
  const endPlusOne = toDateOnly(addDays(parseDate(range.today) || new Date(), 1));
  const rows = (
    await fetchEastmoneyPaged(
      "RPT_PUBLIC_OP_NEWPREDICT",
      {
        sortColumns: "NOTICE_DATE,SECURITY_CODE",
        sortTypes: "-1,1",
        filter: `(NOTICE_DATE>='${range.start}')(NOTICE_DATE<='${endPlusOne}')`
      },
      force
    )
  )
    .filter(isAshareRow)
    .filter((row) => row.IS_LATEST !== "F");
  return groupAshareForecastRows(rows);
}

async function attachAshareForecastNotices(rows = [], force = false) {
  if (!rows.length) return { rows: [], noticeMap: new Map() };
  const noticeMap = await fetchAsharePerformanceNoticeMap(rows, force);
  return {
    rows: rows.map((row) => {
      const notice = noticeMap.get(ashareForecastGroupKey(row));
      return notice ? { ...row, _performanceNotice: notice } : row;
    }),
    noticeMap
  };
}

function isAsharePerformanceNotice(notice) {
  const title = String(notice?.title_ch || notice?.title || "");
  const columns = (notice?.columns || []).map((column) => column.column_name).join(",");
  return /业绩预告|业绩快报/.test(`${title} ${columns}`);
}

async function fetchAsharePerformanceNoticeMap(rows = [], force = false) {
  const groups = new Map();
  for (const row of rows) {
    const code = String(row.SECURITY_CODE || "").slice(0, 6);
    const noticeDate = ashareForecastNoticeDate(row);
    const reportDate = ashareForecastReportDate(row);
    if (!code || !noticeDate) continue;
    const key = `${code}:${noticeDate}:${reportDate}`;
    if (!groups.has(key)) groups.set(key, { code, noticeDate, reportDate });
  }
  const entries = await mapLimit([...groups.values()], 4, async (item) => {
    const noticeDate = parseDate(item.noticeDate);
    const beginDate = noticeDate ? toDateOnly(addDays(noticeDate, -1)) : item.noticeDate;
    const payload = await cachedEastmoneyJson(
      eastmoneyAnnouncementUrl({
        page_size: "30",
        page_index: "1",
        stock_list: item.code,
        begin_time: beginDate,
        end_time: item.noticeDate
      }),
      force,
      CALENDAR_TTL
    );
    const notice = (payload?.data?.list || [])
      .filter(isAsharePerformanceNotice)
      .sort((a, b) => String(b.display_time || b.notice_date || "").localeCompare(String(a.display_time || a.notice_date || "")))[0];
    if (!notice) return null;
    const artCode = notice.art_code || "";
    return {
      key: `${item.code}:${item.noticeDate}:${item.reportDate}`,
      title: notice.title_ch || notice.title || "",
      displayTime: notice.display_time || notice.notice_date || "",
      displayDate: ashareDate(notice.display_time || notice.notice_date),
      noticeDate: ashareDate(notice.notice_date),
      noticePageUrl: artCode ? ashareNoticePageUrl(artCode) : "",
      pdfUrl: artCode ? ashareReportPdfUrl(artCode) : "",
      columns: (notice.columns || []).map((column) => column.column_name)
    };
  });
  return new Map(entries.filter(Boolean).map((entry) => [entry.key, entry]));
}

module.exports = {
  fetchAshareForecastRowsForRange,
  attachAshareForecastNotices,
  isAsharePerformanceNotice,
  fetchAsharePerformanceNoticeMap
};
