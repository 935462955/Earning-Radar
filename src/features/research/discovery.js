const { fetchWebSearchResults } = require("../../clients/web");
const {
  RESEARCH_DISCOVERY_RESULT_LIMIT,
  RESEARCH_DISCOVERY_QUERY_LIMIT,
  RESEARCH_DEFAULT_LOOKBACK_DAYS
} = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { toChinaDateOnly, addDays, parseDate } = require("../../core/date");
const { clampNumber } = require("../../core/number");
const {
  normalizeResearchUrl,
  parseResearchKeywords,
  researchSearchImpact,
  trimResearchText
} = require("./sourceExtraction");

function normalizeResearchLookbackDays(value) {
  return clampNumber(value, RESEARCH_DEFAULT_LOOKBACK_DAYS, 1, 365);
}

function researchTimeWindow(value = {}) {
  const lookbackDays = normalizeResearchLookbackDays(value.lookbackDays ?? value.timeRangeDays ?? value.days);
  const end = toChinaDateOnly();
  const start = toChinaDateOnly(addDays(parseDate(end) || new Date(), -lookbackDays + 1));
  const label = `最近${lookbackDays}天`;
  return {
    lookbackDays,
    start,
    end,
    label,
    queryPrefix: `${label} ${end.slice(0, 7)}`
  };
}

function researchSearchQueries(focus, options = {}) {
  const keywords = parseResearchKeywords(focus);
  const timeWindow = options.timeWindow || researchTimeWindow(options);
  const queries = keywords.flatMap((keyword) => [
    `${timeWindow.queryPrefix} ${keyword} 行业景气 标的 券商研报 公告 新闻`,
    `${timeWindow.queryPrefix} ${keyword} 新业态 新产品 新应用 市场拓展`,
    `${timeWindow.queryPrefix} ${keyword} 财报 调研 交流 订单 供需 价格`,
    `${timeWindow.queryPrefix} ${keyword} 券商 个股数据 PE PB PS PEG 同业估值`,
    `${timeWindow.queryPrefix} ${keyword} 行业数据 价格指数 库存 产能 出货 订单`,
    `${timeWindow.queryPrefix} ${keyword} 政策 支持 产业 建设 招标 项目`,
    `${timeWindow.queryPrefix} ${keyword} 新闻 订单 产能 涨价 供需 龙头 标的`
  ]);
  if (options.autoDiscover || !queries.length) {
    queries.push(
      `${timeWindow.queryPrefix} 多源调研 行业景气 产业趋势 标的 研报 公告 新闻`,
      `${timeWindow.queryPrefix} 新业态 新产品 新应用 高成长 公司 公告 新闻`,
      `${timeWindow.queryPrefix} 财报 调研 交流 订单 供需 价格 景气上行`,
      `${timeWindow.queryPrefix} 政策 支持 产业建设 高景气 标的 项目 招标`,
      `${timeWindow.queryPrefix} 产业趋势 供不应求 价格上涨 订单增长 公告 研报`,
      `${timeWindow.queryPrefix} A股 高景气 业绩高增 估值 PE PB PS 同业比较`,
      `${timeWindow.queryPrefix} 行业 数据 价格指数 库存 产能 出货量 订单`,
      `site:pdf.dfcfw.com ${timeWindow.end.slice(0, 7)} 行业 研报 景气 数据`,
      `site:data.eastmoney.com ${timeWindow.queryPrefix} 行业 数据 估值 景气`,
      `site:emweb.securities.eastmoney.com ${timeWindow.queryPrefix} 估值 行业 公司`,
      `site:cls.cn ${timeWindow.queryPrefix} 行业 景气 订单 价格 标的`,
      `site:stcn.com ${timeWindow.queryPrefix} 券商 公告 行业 景气`,
      `site:gov.cn ${timeWindow.queryPrefix} 产业 政策 项目 支持`,
      `site:miit.gov.cn ${timeWindow.queryPrefix} 产业 政策 通知 项目`
    );
  }
  return [...new Set(queries)].slice(0, RESEARCH_DISCOVERY_QUERY_LIMIT);
}

function normalizeResearchQueries(queries = [], limit = RESEARCH_DISCOVERY_QUERY_LIMIT) {
  const queryLimit = clampNumber(limit, RESEARCH_DISCOVERY_QUERY_LIMIT, 1, 20);
  return [...new Set(
    (Array.isArray(queries) ? queries : [])
      .map((query) => String(query || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
  )].slice(0, queryLimit);
}

async function fetchResearchSearchSources(focus, force = false, options = {}) {
  const timeWindow = options.timeWindow || researchTimeWindow(options);
  const queries = options.queries
    ? normalizeResearchQueries(options.queries, options.queryLimit)
    : researchSearchQueries(focus, { ...options, timeWindow });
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
      const impact = researchSearchImpact(result, search.query, index, focusKeywords);
      if (focusKeywords.length && !impact.matchedFocusKeywords.length) continue;
      seen.add(key);
      sources.push({
        type: "search",
        sourceKind: options.autoDiscover ? "自动发现摘要" : "关键词搜索摘要",
        url: result.url || "",
        title: result.title || "搜索结果",
        status: "partial",
        reason: `搜索摘要，查询：${search.query}，时间范围：${timeWindow.label}`,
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

async function fetchResearchMarketPulseSources(force = false, options = {}) {
  const timeWindow = options.timeWindow || researchTimeWindow(options);
  const pulseQueries = [
    `${timeWindow.queryPrefix} A股 港股 美股 产业趋势 高景气 多源调研`,
    `${timeWindow.queryPrefix} 全球 产业链 景气上行 标的 新闻 公告 研报`,
    `${timeWindow.queryPrefix} 产业趋势 政策 订单 价格 行业数据`,
    `${timeWindow.queryPrefix} 财报 业绩说明会 调研纪要 供需 价格 订单 景气`,
    `${timeWindow.queryPrefix} 券商 中期策略 行业比较 景气度 排名`,
    `${timeWindow.queryPrefix} 高景气 业绩高增 估值低估 供不应求 标的`,
    `site:pdf.dfcfw.com ${timeWindow.end.slice(0, 7)} 中期策略 行业景气 研报 数据`,
    `site:data.eastmoney.com ${timeWindow.queryPrefix} 行业 数据 估值 景气`,
    `site:cls.cn ${timeWindow.queryPrefix} 产业链 景气 订单 价格`,
    `site:stcn.com ${timeWindow.queryPrefix} 券商 公告 行业 景气`,
    `site:gov.cn ${timeWindow.queryPrefix} 产业 政策 项目 支持`
  ];
  const payload = await fetchResearchSearchSources("", force, {
    ...options,
    autoDiscover: true,
    timeWindow,
    queries: pulseQueries,
    queryLimit: Math.min(RESEARCH_DISCOVERY_QUERY_LIMIT, pulseQueries.length),
    limit: options.limit || RESEARCH_DISCOVERY_RESULT_LIMIT
  });
  return {
    ...payload,
    timeWindow,
    method: "先用公告、财报、券商、行业数据、政府政策和新闻等宽泛专业来源抓取近期市场脉冲，再由大模型从脉冲资料中动态生成调研计划；不预设具体行业名单。"
  };
}


module.exports = {
  normalizeResearchLookbackDays,
  researchTimeWindow,
  researchSearchQueries,
  normalizeResearchQueries,
  fetchResearchSearchSources,
  fetchResearchMarketPulseSources
};
