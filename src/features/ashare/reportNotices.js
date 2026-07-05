const { cachedEastmoneyJson, eastmoneyAnnouncementUrl } = require("../../clients/eastmoney");
const { mapLimit } = require("../../core/async");
const { toDateOnly, parseDate, addDays, ashareDate } = require("../../core/date");
const { ashareReportPdfUrl, ashareNoticePageUrl } = require("./market");

function ashareNoticeInput(item) {
  const filing = item?.filing || {};
  const code = String(item?.SECURITY_CODE || item?.symbol || "").slice(0, 6);
  const secucode = item?.SECUCODE || filing.accessionNumber || item?.secucode || "";
  const filingDate = ashareDate(
    item?.NOTICE_DATE ||
      item?.ACTUAL_PUBLISH_DATE ||
      item?.APPOINT_PUBLISH_DATE ||
      filing.filingDate ||
      item?.filingDate ||
      item?.date
  );
  const reportDate = ashareDate(item?.REPORTDATE || item?.REPORT_DATE || filing.reportDate || item?.reportDate);
  if (!code || !filingDate) return null;
  return { code, secucode, filingDate, reportDate };
}

function ashareNoticeKey(item) {
  const input = ashareNoticeInput(item);
  if (!input) return "";
  return `${input.code}:${input.filingDate}:${input.reportDate || ""}`;
}

function ashareReportPeriodPattern(reportDate) {
  const value = ashareDate(reportDate);
  const monthDay = value.slice(5);
  if (monthDay === "03-31") return /(?:一季度|第一季度|1季度|一季报|Q1)[^，。；;:：]{0,12}报告/i;
  if (monthDay === "06-30") return /(?:半年度|中期|半年报)[^，。；;:：]{0,12}报告/i;
  if (monthDay === "09-30") return /(?:三季度|第三季度|3季度|三季报|Q3)[^，。；;:：]{0,12}报告/i;
  if (monthDay === "12-31") return /(?:年度|年报)[^，。；;:：]{0,12}报告/i;
  return /(?:季度|半年度|年度|季报|年报)[^，。；;:：]{0,12}报告/i;
}

function ashareNoticeText(notice) {
  return [
    notice?.title,
    notice?.title_ch,
    ...(notice?.columns || []).map((column) => column.column_name)
  ]
    .filter(Boolean)
    .join(" ");
}

function scoreAshareReportNotice(notice, input) {
  const text = ashareNoticeText(notice);
  if (!text || !notice?.art_code) return null;
  if (/业绩预告|业绩快报|业绩说明会|主要经营数据|问询函|回复|摘要取消|更正|修订|临时公告|提示性公告/.test(text)) {
    return null;
  }
  const periodPattern = ashareReportPeriodPattern(input.reportDate);
  if (!periodPattern.test(text)) return null;

  const noticeDate = ashareDate(notice.notice_date || notice.display_time || notice.sort_date);
  if (input.filingDate && noticeDate && noticeDate !== input.filingDate) return null;

  let score = 0;
  if (noticeDate === input.filingDate) score += 50;
  const reportYear = String(input.reportDate || "").slice(0, 4);
  if (reportYear && text.includes(`${reportYear}年`)) score += 20;
  if (/报告全文|年度报告全文|一季度报告全文|半年度报告全文|三季度报告全文/.test(text)) score += 10;
  if (/摘要/.test(text)) score -= 15;
  if (/英文版|英文/.test(text)) score -= 20;
  return score;
}

async function fetchAshareReportNoticeMap(items, force = false) {
  const inputs = items.map(ashareNoticeInput).filter(Boolean);
  if (!inputs.length) return new Map();

  const byDate = new Map();
  for (const input of inputs) {
    if (!byDate.has(input.filingDate)) byDate.set(input.filingDate, []);
    byDate.get(input.filingDate).push(input);
  }

  const pages = await mapLimit([...byDate.entries()], 3, async ([filingDate, datedInputs]) => {
    const date = parseDate(filingDate);
    if (!date) return [];
    const begin = toDateOnly(addDays(date, -1));
    const end = toDateOnly(addDays(date, 1));
    const byCode = new Map();
    for (const input of datedInputs) {
      if (!byCode.has(input.code)) byCode.set(input.code, []);
      byCode.get(input.code).push(input);
    }
    const codes = [...byCode.keys()];
    const chunks = [];
    for (let index = 0; index < codes.length; index += 80) {
      chunks.push(codes.slice(index, index + 80));
    }
    return mapLimit(chunks, 3, async (chunk) => {
      const pageSize = 100;
      const base = {
        page_size: String(pageSize),
        stock_list: chunk.join(","),
        begin_time: begin,
        end_time: end
      };
      const first = await cachedEastmoneyJson(eastmoneyAnnouncementUrl({ ...base, page_index: "1" }), force);
      const notices = [...(first?.data?.list || [])];
      const total = Number(first?.data?.total_hits || notices.length);
      const pageCount = Math.min(Math.ceil(total / pageSize), 20);
      if (pageCount > 1) {
        const rest = await mapLimit(
          Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
          3,
          (pageIndex) =>
            cachedEastmoneyJson(
              eastmoneyAnnouncementUrl({ ...base, page_index: String(pageIndex) }),
              force
            )
        );
        for (const page of rest) notices.push(...(page?.data?.list || []));
      }
      return { notices, byCode };
    });
  });

  const bestByKey = new Map();
  for (const group of pages.flat(2)) {
    for (const notice of group.notices || []) {
      const noticeCodes = (notice.codes || []).map((item) => String(item.stock_code || "").slice(0, 6));
      for (const code of noticeCodes) {
        for (const input of group.byCode.get(code) || []) {
          const score = scoreAshareReportNotice(notice, input);
          if (score == null) continue;
          const key = `${input.code}:${input.filingDate}:${input.reportDate || ""}`;
          const current = bestByKey.get(key);
          if (current && current.score >= score) continue;
          bestByKey.set(key, {
            score,
            artCode: notice.art_code,
            title: notice.title_ch || notice.title || "",
            noticePageUrl: ashareNoticePageUrl(notice.art_code),
            pdfUrl: ashareReportPdfUrl(notice.art_code)
          });
        }
      }
    }
  }
  return bestByKey;
}

module.exports = {
  ashareNoticeInput,
  ashareNoticeKey,
  ashareReportPeriodPattern,
  ashareNoticeText,
  scoreAshareReportNotice,
  fetchAshareReportNoticeMap
};
