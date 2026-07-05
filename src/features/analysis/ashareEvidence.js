const { cachedEastmoneyJson, eastmoneyAnnouncementUrl } = require("../../clients/eastmoney");
const { cachedPdfText } = require("../../clients/pdf");
const { TEXT_TTL, PROFILE_TTL } = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { toDateOnly, ashareDate } = require("../../core/date");
const { normalizeTicker } = require("../../core/symbols");
const { ashareReportPdfUrl, ashareNoticePageUrl } = require("../ashare/market");
const { ashareNoticeText } = require("../ashare/reportNotices");
const { evidenceExcerpts, riskEvidenceExcerpts } = require("./evidenceExcerpts");

async function fetchAshareNoticesForEvidence(code, secucode, force = false) {
  const end = toDateOnly(new Date());
  const begin = "2000-01-01";
  const pageSize = 100;
  const first = await cachedEastmoneyJson(
    eastmoneyAnnouncementUrl({
      page_size: String(pageSize),
      page_index: "1",
      stock_list: code,
      begin_time: begin,
      end_time: end
    }),
    force,
    PROFILE_TTL
  );
  const notices = [...(first?.data?.list || [])];
  const total = Number(first?.data?.total_hits || notices.length);
  const pageCount = Math.min(Math.ceil(total / pageSize), 12);
  if (pageCount > 1) {
    const pages = await mapLimit(
      Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
      3,
      (pageIndex) =>
        cachedEastmoneyJson(
          eastmoneyAnnouncementUrl({
            page_size: String(pageSize),
            page_index: String(pageIndex),
            stock_list: code,
            begin_time: begin,
            end_time: end
          }),
          force,
          PROFILE_TTL
        )
    );
    for (const page of pages) notices.push(...(page?.data?.list || []));
  }
  return notices
    .filter((notice) => (notice.codes || []).some((item) => String(item.stock_code || "").slice(0, 6) === code))
    .map((notice) => ({
      ...notice,
      secucode
    }));
}

function pickAshareEvidenceDoc(notices, category, pattern, options = {}) {
  const notice = notices
    .filter((item) => {
      const text = ashareNoticeText(item);
      if (!pattern.test(text)) return false;
      if (options.excludePattern?.test(text)) return false;
      return true;
    })
    .sort((a, b) => String(b.notice_date || b.display_time || "").localeCompare(String(a.notice_date || a.display_time || "")))[0];
  if (!notice) {
    return {
      category,
      status: "missing",
      title: category,
      reason: "未在东方财富公告列表中找到匹配公告"
    };
  }
  const artCode = notice.art_code;
  return {
    category,
    status: "pending",
    title: notice.title_ch || notice.title || category,
    filingDate: ashareDate(notice.notice_date || notice.display_time || notice.sort_date),
    url: ashareReportPdfUrl(artCode),
    noticePageUrl: ashareNoticePageUrl(artCode),
    artCode,
    excerpts: []
  };
}

async function ashareDocumentEvidence(doc, force = false) {
  if (!doc || doc.status === "missing") return doc;
  const base = {
    ...doc,
    form: doc.category === "financialReport" ? "A股财报 PDF" : "A股公告 PDF"
  };
  if (!base.url) {
    return {
      ...base,
      status: "failed",
      reason: "公告缺少 PDF 链接",
      excerpts: [],
      riskExcerpts: []
    };
  }
  try {
    const pageLast = base.category === "prospectus" ? 120 : 90;
    const text = await cachedPdfText(base.url, force, TEXT_TTL, { first: 1, last: pageLast });
    if (!text) {
      return {
        ...base,
        status: "failed",
        reason: "PDF 正文为空或无法抽取文字",
        excerpts: [],
        riskExcerpts: []
      };
    }
    const excerpts = evidenceExcerpts(text, base, 10);
    const riskExcerpts = riskEvidenceExcerpts(text, base, 12);
    return {
      ...base,
      status: "ok",
      reason: "",
      excerptCount: excerpts.length,
      riskExcerptCount: riskExcerpts.length,
      textLength: text.length,
      pageRange: `1-${pageLast}`,
      excerpts,
      riskExcerpts,
      textSample: text.slice(0, 900)
    };
  } catch (error) {
    return {
      ...base,
      status: "failed",
      reason: `PDF 正文解析失败：${error.message}`,
      excerpts: [],
      riskExcerpts: []
    };
  }
}

async function buildAshareEvidencePackage(financials, profile, force = false) {
  const code = normalizeTicker(financials.symbol).slice(0, 6);
  const secucode = code.startsWith("6") ? `${code}.SH` : code.startsWith("8") || code.startsWith("9") ? `${code}.BJ` : `${code}.SZ`;
  let notices = [];
  try {
    notices = await fetchAshareNoticesForEvidence(code, secucode, force);
  } catch (error) {
    return {
      source: "东方财富公告列表",
      coverage: [
        { category: "companyProfile", status: profile?.businessDescription ? "ok" : "partial", title: "公司主营/行业资料" },
        { category: "announcements", status: "failed", title: "公告列表", reason: error.message }
      ],
      documents: [],
      failures: [{ category: "announcements", reason: error.message }]
    };
  }
  const documents = await mapLimit(
    [
      pickAshareEvidenceDoc(
        notices,
        "financialReport",
        /(?:年度报告|一季度报告|第一季度报告|半年度报告|三季度报告|第三季度报告)(?!摘要)|报告全文/,
        { excludePattern: /投资者关系|活动记录|交流会|说明会|调研|业绩预告|业绩快报|问询|回复|摘要/ }
      ),
      pickAshareEvidenceDoc(notices, "prospectus", /招股说明书/),
      pickAshareEvidenceDoc(notices, "investorRelations", /投资者关系活动记录|调研|业绩说明会/)
    ],
    2,
    (doc) => ashareDocumentEvidence(doc, force)
  );
  const coverage = [
    {
      category: "companyProfile",
      status: profile?.businessDescription ? "ok" : "partial",
      title: "公司主营/行业资料",
      source: profile?.profileSource || "",
      reason: profile?.businessDescription ? "" : "公司简介较少，产品和竞争格局证据不足"
    },
    ...documents.map((doc) => ({
      category: doc.category,
      status: doc.status,
      title: doc.title,
      url: doc.url || doc.noticePageUrl || "",
      reason: doc.reason || "",
      excerptCount: doc.excerptCount || 0,
      riskExcerptCount: doc.riskExcerptCount || 0,
      textLength: doc.textLength || 0
    }))
  ];
  return {
    source: "东方财富公告列表",
    coverage,
    documents,
    failures: coverage.filter((item) => item.status !== "ok")
  };
}

module.exports = {
  fetchAshareNoticesForEvidence,
  pickAshareEvidenceDoc,
  ashareDocumentEvidence,
  buildAshareEvidencePackage
};
