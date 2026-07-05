const {
  cachedEastmoneyJson,
  eastmoneyAnnouncementUrl
} = require("../../clients/eastmoney");
const { cachedPdfText } = require("../../clients/pdf");
const { cachedSecJson, cachedSecText } = require("../../clients/sec");
const { TEXT_TTL, PROFILE_TTL } = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { toDateOnly, addDays, ashareDate } = require("../../core/date");
const { stripHtml } = require("../../core/htmlText");
const { normalizeTicker, cikPad } = require("../../core/symbols");
const {
  ashareReportPdfUrl,
  ashareNoticePageUrl
} = require("../ashare/market");
const { ashareNoticeText } = require("../ashare/reportNotices");
const { hasMeaningfulContext } = require("./context");
const { contextAround } = require("../ranking/signals");
const {
  zipFilings,
  latestFilingByForms
} = require("../us/filings");
const { secFilingUrl } = require("../us/market");
const { loadTickerMap } = require("../universe");

const ANALYSIS_EVIDENCE_PATTERNS = [
  { label: "需求/订单", pattern: /(?:demand|orders?|bookings?|backlog|客户需求|订单|在手订单|需求旺盛|供不应求)/gi },
  { label: "定价权/价格", pattern: /(?:pricing|price increases?|average selling price|ASP|gross margin|价格|涨价|单价|毛利率|定价)/gi },
  { label: "竞争/壁垒", pattern: /(?:competition|competitive|competitors?|market share|moat|barrier|substitute|竞争|市占率|替代|壁垒|垄断|寡头)/gi },
  { label: "产能/供给", pattern: /(?:capacity|supply|production|inventory|utilization|产能|供给|库存|稼动率|扩产)/gi },
  { label: "客户/集中度", pattern: /(?:customer concentration|major customers?|top customers?|客户集中|前五大客户|主要客户|大客户)/gi },
  { label: "持续性/展望", pattern: /(?:guidance|outlook|expect|forecast|sustainable|visibility|展望|预计|指引|持续|可持续|确定性)/gi },
  { label: "现金流/回款", pattern: /(?:cash flow|receivables?|collection|working capital|现金流|应收|回款|营运资金)/gi }
];

const ANALYSIS_RISK_PATTERNS = [
  { label: "现金流背离", pattern: /(?:经营活动产生的现金流量净额|经营现金流|现金流量|cash flow|operating cash).*?(?:为负|下降|减少|恶化|低于|背离|净流出|negative|decline|decrease|used in)/gi },
  { label: "应收/回款风险", pattern: /(?:应收账款|应收款项|坏账|信用减值|回款|账龄|receivables?|allowance for credit losses|credit loss|collection)/gi },
  { label: "存货/跌价风险", pattern: /(?:存货|库存|跌价准备|滞销|减值|inventory|write-down|obsolete|slow-moving)/gi },
  { label: "客户集中风险", pattern: /(?:客户集中|前五大客户|第一大客户|主要客户|major customer|customer concentration|top customer)/gi },
  { label: "毛利率/价格压力", pattern: /(?:毛利率|销售价格|产品价格|价格下降|价格波动|gross margin|pricing pressure|average selling price|ASP)/gi },
  { label: "负债/流动性风险", pattern: /(?:资产负债率|短期借款|有息负债|流动性|偿债|债务|liquidity|debt|borrowings|going concern)/gi },
  { label: "收入确认风险", pattern: /(?:收入确认|履约义务|合同资产|合同负债|退货|返利|revenue recognition|performance obligation|contract asset|contract liability)/gi },
  { label: "诉讼/担保/或有事项", pattern: /(?:诉讼|仲裁|担保|或有负债|预计负债|违规|处罚|litigation|arbitration|guarantee|contingenc|penalt)/gi },
  { label: "关联交易/资金占用", pattern: /(?:关联交易|关联方|资金占用|非经营性资金|related part|connected transaction)/gi },
  { label: "审计/内控风险", pattern: /(?:非标|保留意见|强调事项|内部控制|重大缺陷|material weakness|internal control|qualified opinion|emphasis of matter)/gi }
];

function matchedEvidenceExcerpts(text, doc = {}, patterns = ANALYSIS_EVIDENCE_PATTERNS, limit = 10) {
  const output = [];
  const seen = new Set();
  for (const item of patterns) {
    item.pattern.lastIndex = 0;
    let match;
    while ((match = item.pattern.exec(text)) && output.length < limit) {
      const context = contextAround(text, match.index, match[0].length);
      const key = `${item.label}:${context}`;
      if (seen.has(key)) continue;
      seen.add(key);
      output.push({
        label: item.label,
        phrase: match[0],
        context,
        form: doc.form || "",
        filingDate: doc.filingDate || "",
        url: doc.url || ""
      });
      break;
    }
    if (output.length >= limit) break;
  }
  return output;
}

function evidenceExcerpts(text, doc = {}, limit = 10) {
  return matchedEvidenceExcerpts(text, doc, ANALYSIS_EVIDENCE_PATTERNS, limit);
}

function riskEvidenceExcerpts(text, doc = {}, limit = 12) {
  return matchedEvidenceExcerpts(text, doc, ANALYSIS_RISK_PATTERNS, limit);
}

async function secDocumentEvidence(cik, filing, category, force = false) {
  if (!filing) {
    return {
      category,
      status: "missing",
      title: category,
      reason: "未找到匹配的 SEC 文件"
    };
  }
  const url = secFilingUrl(cik, filing.accessionNumber, filing.primaryDocument);
  const base = {
    category,
    status: "ok",
    title: `${filing.form} ${filing.filingDate || ""}`,
    form: filing.form,
    filingDate: filing.filingDate || "",
    reportDate: filing.reportDate || "",
    accessionNumber: filing.accessionNumber || "",
    primaryDocument: filing.primaryDocument || "",
    url
  };
  try {
    const html = await cachedSecText(url, force, TEXT_TTL);
    const text = stripHtml(html);
    const excerpts = evidenceExcerpts(text, base);
    const riskExcerpts = riskEvidenceExcerpts(text, base);
    return {
      ...base,
      excerptCount: excerpts.length,
      riskExcerptCount: riskExcerpts.length,
      textLength: text.length,
      excerpts,
      riskExcerpts,
      textSample: text.slice(0, 900)
    };
  } catch (error) {
    return {
      ...base,
      status: "failed",
      reason: error.message,
      excerpts: [],
      riskExcerpts: []
    };
  }
}

async function buildUsEvidencePackage(financials, profile, force = false) {
  const normalized = normalizeTicker(financials.symbol);
  const tickerMap = await loadTickerMap(force);
  const company = tickerMap.get(normalized);
  if (!company?.cik) {
    return {
      coverage: [
        { category: "companyProfile", status: profile?.status === "ok" ? "ok" : "partial", title: "公司资料" },
        { category: "secFilings", status: "failed", title: "SEC 文件", reason: "未找到 CIK，无法拉取 SEC 文件" }
      ],
      documents: [],
      failures: [{ category: "secFilings", reason: "未找到 CIK" }]
    };
  }
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(company.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, force, PROFILE_TTL);
  const filings = zipFilings(submissions.filings?.recent);
  const latestReport = latestFilingByForms(filings, ["10-Q", "10-K", "20-F", "40-F"]);
  const prospectus = latestFilingByForms(filings, ["S-1", "S-1/A", "F-1", "F-1/A", "424B4", "424B5"]);
  const release = latestFilingByForms(filings, ["8-K", "6-K"], { since: addDays(new Date(), -240).toISOString().slice(0, 10) });
  const documents = await mapLimit(
    [
      { filing: latestReport, category: "financialReport" },
      { filing: prospectus, category: "prospectus" },
      { filing: release, category: "earningsRelease" }
    ],
    2,
    (item) => secDocumentEvidence(company.cik, item.filing, item.category, force)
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
      url: doc.url || "",
      reason: doc.reason || "",
      excerptCount: doc.excerptCount || 0,
      riskExcerptCount: doc.riskExcerptCount || 0,
      textLength: doc.textLength || 0
    }))
  ];
  return {
    source: "SEC submissions primary documents",
    coverage,
    documents,
    failures: coverage.filter((item) => item.status !== "ok")
  };
}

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

async function buildAnalysisEvidencePackage(financials, profile, force = false, externalContext = {}) {
  const external = externalContext || {};
  const packagePayload =
    financials.market === "cn"
      ? await buildAshareEvidencePackage(financials, profile, force)
      : await buildUsEvidencePackage(financials, profile, force);
  const macroStatus = hasMeaningfulContext(external.macroPolicy)
    ? external.macroPolicy.status === "partial"
      ? "partial"
      : "ok"
    : "missing";
  const industryStatus = hasMeaningfulContext(external.industryView)
    ? external.industryView.status === "partial"
      ? "partial"
      : "ok"
    : "missing";
  const macroCoverage = {
    category: "macroPolicy",
    status: macroStatus,
    title: "当前经济/货币政策上下文",
    source: external.macroPolicy?.source || "",
    reason: macroStatus === "ok"
      ? ""
      : macroStatus === "partial"
        ? "未填写本地宏观配置，已使用默认分析框架；不能替代实时政策和利率数据"
      : "config/analysis-context.local.json 未填写宏观和货币政策，AI 不能凭空判断"
  };
  const industryCoverage = {
    category: "industryContext",
    status: industryStatus,
    title: "行业景气/天花板上下文",
    source: external.industryView?.source || "",
    reason: industryStatus === "ok"
      ? ""
      : industryStatus === "partial"
        ? "未匹配本地行业配置，已根据行业/主营生成默认框架；不能替代实时价格、订单和库存数据"
      : "config/analysis-context.local.json 未匹配到行业上下文，AI 只能基于财务和公司资料判断"
  };
  return {
    ...packagePayload,
    coverage: [...(packagePayload.coverage || []), macroCoverage, industryCoverage],
    failures: [...(packagePayload.failures || []), macroCoverage, industryCoverage].filter((item) => item.status !== "ok")
  };
}

module.exports = {
  ANALYSIS_EVIDENCE_PATTERNS,
  ANALYSIS_RISK_PATTERNS,
  matchedEvidenceExcerpts,
  evidenceExcerpts,
  riskEvidenceExcerpts,
  secDocumentEvidence,
  buildUsEvidencePackage,
  fetchAshareNoticesForEvidence,
  pickAshareEvidenceDoc,
  ashareDocumentEvidence,
  buildAshareEvidencePackage,
  buildAnalysisEvidencePackage
};
