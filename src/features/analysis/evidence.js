const { hasMeaningfulContext } = require("./context");
const excerptEvidence = require("./evidenceExcerpts");
const secEvidence = require("./secEvidence");
const ashareEvidence = require("./ashareEvidence");

async function buildAnalysisEvidencePackage(financials, profile, force = false, externalContext = {}) {
  const external = externalContext || {};
  const packagePayload =
    financials.market === "cn"
      ? await ashareEvidence.buildAshareEvidencePackage(financials, profile, force)
      : await secEvidence.buildUsEvidencePackage(financials, profile, force);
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
  ...excerptEvidence,
  ...secEvidence,
  ...ashareEvidence,
  buildAnalysisEvidencePackage
};
