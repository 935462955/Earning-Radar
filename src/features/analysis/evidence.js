const { hasMeaningfulContext } = require("./context");
const excerptEvidence = require("./evidenceExcerpts");
const secEvidence = require("./secEvidence");
const ashareEvidence = require("./ashareEvidence");

function externalContextCoverageStatus(section = {}) {
  if (!hasMeaningfulContext(section)) return "missing";
  const documents = Array.isArray(section.documents) ? section.documents : [];
  const okDocumentCount = documents.filter((doc) => doc.status === "ok" && doc.textSample).length;
  if (section.status === "ok" || okDocumentCount > 0) return "ok";
  const webResultCount = Array.isArray(section.webResults) ? section.webResults.length : 0;
  if (section.status === "partial" || webResultCount > 0) return "partial";
  return "ok";
}

function externalContextCoverageReason(section = {}, status, fallbackPartialReason, fallbackMissingReason) {
  const documents = Array.isArray(section.documents) ? section.documents : [];
  const okDocumentCount = documents.filter((doc) => doc.status === "ok" && doc.textSample).length;
  const webResultCount = Array.isArray(section.webResults) ? section.webResults.length : 0;
  if (status === "ok" && okDocumentCount > 0) {
    return `已联网补充 ${okDocumentCount} 个公开网页/PDF 正文摘要，可作为外部证据；搜索摘要仍需降级使用`;
  }
  if (status === "partial" && webResultCount > 0) {
    return `已联网检索 ${webResultCount} 条公开网页摘要，但正文不足；只能作为待验证线索`;
  }
  if (status === "partial") return fallbackPartialReason;
  if (status === "missing") return fallbackMissingReason;
  return "";
}

async function buildAnalysisEvidencePackage(financials, profile, force = false, externalContext = {}) {
  const external = externalContext || {};
  const packagePayload =
    financials.market === "cn"
      ? await ashareEvidence.buildAshareEvidencePackage(financials, profile, force)
      : await secEvidence.buildUsEvidencePackage(financials, profile, force);
  const macroStatus = externalContextCoverageStatus(external.macroPolicy);
  const industryStatus = externalContextCoverageStatus(external.industryView);
  const companyStatus = externalContextCoverageStatus(external.companyOverride);
  const macroCoverage = {
    category: "macroPolicy",
    status: macroStatus,
    title: "当前经济/货币政策上下文",
    source: external.macroPolicy?.source || "",
    url: external.macroPolicy?.documents?.find((doc) => doc.status === "ok")?.url || "",
    reason: externalContextCoverageReason(
      external.macroPolicy,
      macroStatus,
      "未填写本地宏观配置，已使用默认分析框架；不能替代实时政策和利率数据",
      "config/analysis-context.local.json 未填写宏观和货币政策，AI 不能凭空判断"
    )
  };
  const industryCoverage = {
    category: "industryContext",
    status: industryStatus,
    title: "行业景气/天花板上下文",
    source: external.industryView?.source || "",
    url: external.industryView?.documents?.find((doc) => doc.status === "ok")?.url || "",
    reason: externalContextCoverageReason(
      external.industryView,
      industryStatus,
      "未匹配本地行业配置，已根据行业/主营生成默认框架；不能替代实时价格、订单和库存数据",
      "config/analysis-context.local.json 未匹配到行业上下文，AI 只能基于财务和公司资料判断"
    )
  };
  const companyCoverage = {
    category: "companyCompetitiveContext",
    status: companyStatus,
    title: "公司壁垒/竞争格局上下文",
    source: external.companyOverride?.source || "",
    url: external.companyOverride?.documents?.find((doc) => doc.status === "ok")?.url || "",
    reason: externalContextCoverageReason(
      external.companyOverride,
      companyStatus,
      "已联网检索公司竞争格局，但缺少正文证据；只能作为待验证线索",
      "本地配置和联网补充均未取得公司壁垒、市场份额、客户认证、竞争对手或专利资料"
    )
  };
  return {
    ...packagePayload,
    coverage: [...(packagePayload.coverage || []), macroCoverage, industryCoverage, companyCoverage],
    failures: [...(packagePayload.failures || []), macroCoverage, industryCoverage, companyCoverage].filter((item) => item.status !== "ok")
  };
}

module.exports = {
  ...excerptEvidence,
  ...secEvidence,
  ...ashareEvidence,
  buildAnalysisEvidencePackage
};
