const { cachedSecJson, cachedSecText } = require("../../clients/sec");
const { TEXT_TTL, PROFILE_TTL } = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { addDays } = require("../../core/date");
const { stripHtml } = require("../../core/htmlText");
const { normalizeTicker, cikPad } = require("../../core/symbols");
const { evidenceExcerpts, riskEvidenceExcerpts } = require("./evidenceExcerpts");
const { zipFilings, latestFilingByForms } = require("../us/filings");
const { secFilingUrl } = require("../us/market");
const { loadTickerMap } = require("../universe");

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

module.exports = {
  secDocumentEvidence,
  buildUsEvidencePackage
};
