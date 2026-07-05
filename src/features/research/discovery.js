const { fetchWebSearchResults } = require("../../clients/web");
const {
  RESEARCH_DISCOVERY_RESULT_LIMIT,
  RESEARCH_DISCOVERY_QUERY_LIMIT
} = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { clampNumber } = require("../../core/number");
const {
  normalizeResearchUrl,
  parseResearchKeywords,
  researchSearchImpact,
  trimResearchText
} = require("./sourceExtraction");

function researchSearchQueries(focus, options = {}) {
  const keywords = parseResearchKeywords(focus);
  const queries = keywords.flatMap((keyword) => [
    `${keyword} 行业研究 研报 景气 标的 2026`,
    `${keyword} 新业态 新产品 新应用 市场拓展 2026`,
    `${keyword} 财报 调研 交流 订单 供需 价格 2026`,
    `${keyword} 政策 支持 产业 建设 龙头 标的 2026`
  ]);
  if (options.autoDiscover || !queries.length) {
    queries.push(
      "2026 最新 券商研报 行业景气 标的",
      "2026 新业态 新产品 新应用 高成长 公司 研报",
      "2026 财报 投资者关系 调研 行业景气 上行 订单 价格 供需",
      "2026 政策 支持 产业建设 高景气 标的 券商研报",
      "2026 产业趋势 AI 算力 存储 机器人 铜 船舶 供不应求",
      "site:pdf.dfcfw.com 2026 行业 研报 景气",
      "site:cls.cn 2026 行业 景气 研报 标的",
      "site:stcn.com 2026 券商 研报 行业 景气"
    );
  }
  return [...new Set(queries)].slice(0, RESEARCH_DISCOVERY_QUERY_LIMIT);
}

async function fetchResearchSearchSources(focus, force = false, options = {}) {
  const queries = researchSearchQueries(focus, options);
  if (!queries.length) return { searches: [], sources: [] };
  const limit = clampNumber(options.limit, options.autoDiscover ? RESEARCH_DISCOVERY_RESULT_LIMIT : 10, 1, 40);
  const focusKeywords = parseResearchKeywords(focus);
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, options.autoDiscover ? 6 : 5));
  const seen = new Set();
  const sources = [];
  for (const search of searches) {
    if (search?.error) continue;
    for (const [index, result] of (search.results || []).entries()) {
      const key = normalizeResearchUrl(result.url) || result.url || result.title;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const impact = researchSearchImpact(result, search.query, index, focusKeywords);
      sources.push({
        type: "search",
        sourceKind: options.autoDiscover ? "自动发现摘要" : "关键词搜索摘要",
        url: result.url || "",
        title: result.title || "搜索结果",
        status: "partial",
        reason: `搜索摘要，查询：${search.query}`,
        charCount: String(result.snippet || "").length,
        textSample: trimResearchText([result.title, result.snippet].filter(Boolean).join("。"), 900),
        impactScore: impact.impactScore,
        impactReasons: impact.impactReasons
      });
      if (sources.length >= limit * 2) break;
    }
    if (sources.length >= limit * 2) break;
  }
  sources.sort((a, b) => (b.impactScore || 0) - (a.impactScore || 0));
  return { searches, sources: sources.slice(0, limit) };
}


module.exports = {
  researchSearchQueries,
  fetchResearchSearchSources
};
