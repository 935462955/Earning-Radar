const path = require("node:path");
const { URL } = require("node:url");

const { cachedPdfText } = require("../../clients/pdf");
const { cachedPublicText, fetchWebSearchResults } = require("../../clients/web");
const {
  WEB_CONTEXT_TTL,
  RESEARCH_SOURCE_TEXT_LIMIT,
  RESEARCH_TOTAL_TEXT_LIMIT,
  RESEARCH_DISCOVERY_RESULT_LIMIT,
  RESEARCH_DISCOVERY_QUERY_LIMIT
} = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { decodeHtmlEntities, textFromHtmlFragment } = require("../../core/htmlText");
const { clampNumber, finiteOrNull } = require("../../core/number");

const RESEARCH_AUTHORITY_DOMAINS = [
  ["pdf.dfcfw.com", 28, "东方财富研报 PDF"],
  ["data.eastmoney.com", 24, "东方财富数据"],
  ["eastmoney.com", 22, "东方财富"],
  ["cls.cn", 22, "财联社"],
  ["stcn.com", 22, "证券时报"],
  ["cnstock.com", 21, "上海证券报"],
  ["cs.com.cn", 21, "中国证券报"],
  ["sse.com.cn", 25, "上交所"],
  ["szse.cn", 25, "深交所"],
  ["sec.gov", 25, "SEC"],
  ["hkexnews.hk", 24, "港交所"],
  ["finance.sina.com.cn", 16, "新浪财经"],
  ["10jqka.com.cn", 16, "同花顺"],
  ["iwencai.com", 16, "同花顺问财"],
  ["yicai.com", 18, "第一财经"]
];

const RESEARCH_DIRECTION_FRAMEWORK = [
  {
    id: "life-product",
    name: "生活/产品入口",
    question: "最近两年世界出现了什么新业态、新产品、新应用场景，哪些公司持续推出新品、拓市场、打开新场景。",
    positiveSignals: ["持续高成长", "新品放量", "新应用场景", "市场拓展超预期", "用户/客户快速增长"],
    sourceHints: ["新品发布", "产业趋势文章", "消费者/企业应用案例", "公司公告和官网"]
  },
  {
    id: "professional-data",
    name: "专业资料入口",
    question: "从财报、调研、交流、投研资料看，哪些行业处于景气上行，哪些行业到拐点，哪些行业景气度爆满。",
    positiveSignals: ["营收/利润加速", "订单/合同负债增长", "供不应求", "价格上行", "库存去化", "资本开支扩张"],
    sourceHints: ["财报", "业绩说明会", "投资者关系活动记录", "券商研报", "行业协会数据"]
  },
  {
    id: "policy-news",
    name: "新闻/政策入口",
    question: "政策在扶持什么，产业在建设什么，公司在蓬勃发展什么，政策和资本开支是否正在形成共振。",
    positiveSignals: ["政策支持", "重大项目建设", "产业链国产化", "补贴/订单/招标落地", "基建或产能扩张"],
    sourceHints: ["政府/监管文件", "交易所公告", "权威财经新闻", "招投标和项目建设新闻"]
  }
];

function researchAnalysisResponseSchema() {
  const stringArray = {
    type: "array",
    items: { type: "string" }
  };
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "summary",
      "marketView",
      "hotIndustries",
      "targets",
      "crossSignals",
      "evidenceGaps",
      "risks",
      "watchItems",
      "disclaimer"
    ],
    properties: {
      summary: { type: "string" },
      marketView: stringArray,
      hotIndustries: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["industry", "heatScore", "trend", "confidence", "evidence", "drivers", "risks", "relatedTargets"],
          properties: {
            industry: { type: "string" },
            heatScore: { type: "number" },
            trend: { type: "string" },
            confidence: { type: "string" },
            evidence: stringArray,
            drivers: stringArray,
            risks: stringArray,
            relatedTargets: stringArray
          }
        }
      },
      targets: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "symbol", "market", "industry", "score", "logic", "evidence", "risks", "sourceUrls"],
          properties: {
            name: { type: "string" },
            symbol: { type: "string" },
            market: { type: "string" },
            industry: { type: "string" },
            score: { type: "number" },
            logic: { type: "string" },
            evidence: stringArray,
            risks: stringArray,
            sourceUrls: stringArray
          }
        }
      },
      crossSignals: stringArray,
      evidenceGaps: stringArray,
      risks: stringArray,
      watchItems: stringArray,
      disclaimer: { type: "string" }
    }
  };
}

function normalizeResearchUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    return url.href;
  } catch {
    return "";
  }
}

function researchUrlInputItems(value) {
  return (Array.isArray(value) ? value : String(value || "").split(/[\n,，\s]+/))
    .map((item) => String(item || "").trim())
    .filter(Boolean);
}

function parseResearchUrls(value) {
  const rawItems = researchUrlInputItems(value);
  return [
    ...new Set(
      rawItems
        .map(normalizeResearchUrl)
        .filter(Boolean)
    )
  ].slice(0, 12);
}

function parseResearchKeywords(value) {
  return [
    ...new Set(
      String(value || "")
        .split(/[\n,，;；]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ].slice(0, 8);
}

function decodeJsLikeString(value = "") {
  return decodeHtmlEntities(
    String(value)
      .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\n|\\r|\\t/g, " ")
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\")
  ).trim();
}

function htmlMetaContent(html = "", name = "") {
  const tags = String(html).match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const attrName = tag.match(/\b(?:name|property)=["']([^"']+)["']/i)?.[1];
    if (attrName !== name) continue;
    const content = tag.match(/\bcontent=(["'])([\s\S]*?)\1/i)?.[2];
    if (content) return decodeHtmlEntities(content).trim();
  }
  return "";
}

function htmlTitle(html = "") {
  const wechatTitle = String(html).match(/var\s+msg_title\s*=\s*['"]([\s\S]*?)['"]\s*;/i)?.[1];
  if (wechatTitle) return decodeJsLikeString(wechatTitle);
  const ogTitle = htmlMetaContent(html, "og:title");
  if (ogTitle) return ogTitle;
  const title = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return title ? textFromHtmlFragment(title) : "";
}

function researchTextFromHtml(html = "") {
  const source = String(html || "");
  const candidates = [];
  const wechatDesc = source.match(/var\s+msg_desc\s*=\s*['"]([\s\S]*?)['"]\s*;/i)?.[1];
  if (wechatDesc) candidates.push(decodeJsLikeString(wechatDesc));
  const metaDesc = htmlMetaContent(source, "description") || htmlMetaContent(source, "og:description");
  if (metaDesc) candidates.push(metaDesc);
  const jsContent = source.match(/<div[^>]+id=["']js_content["'][^>]*>([\s\S]*?)(?:<\/div>\s*<script|<script)/i)?.[1];
  if (jsContent) candidates.push(textFromHtmlFragment(jsContent));
  const article = source.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  if (article) candidates.push(textFromHtmlFragment(article));
  const main = source.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1];
  if (main) candidates.push(textFromHtmlFragment(main));
  const body = source
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ");
  candidates.push(textFromHtmlFragment(body));
  return candidates
    .map((item) => String(item || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)[0] || "";
}

function trimResearchText(value = "", limit = RESEARCH_SOURCE_TEXT_LIMIT) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function researchUrlHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function researchAuthorityInfo(url) {
  const host = researchUrlHost(url);
  if (!host) return { score: 0, label: "" };
  for (const [domain, score, label] of RESEARCH_AUTHORITY_DOMAINS) {
    if (host === domain || host.endsWith(`.${domain}`)) return { score, label };
  }
  if (host.endsWith(".gov.cn")) return { score: 24, label: "政府/监管网站" };
  if (host.endsWith(".org.cn")) return { score: 14, label: "行业组织网站" };
  return { score: 0, label: "" };
}

function researchSourceImpactFields(options = {}) {
  const impactScore = finiteOrNull(options.impactScore);
  return {
    sourceKind: options.sourceKind || "",
    impactScore: impactScore == null ? null : impactScore,
    impactReasons: Array.isArray(options.impactReasons) ? options.impactReasons.filter(Boolean).slice(0, 5) : []
  };
}

function researchTitleFromUrl(url) {
  try {
    const parsed = new URL(url);
    const file = decodeURIComponent(path.basename(parsed.pathname || "") || "");
    return file && file !== "/" ? file : parsed.hostname;
  } catch {
    return String(url || "");
  }
}

function researchIsPdfUrl(url) {
  try {
    const parsed = new URL(url);
    return /\.pdf$/i.test(parsed.pathname || "") || /\.pdf(?:[?#]|$)/i.test(url);
  } catch {
    return /\.pdf(?:[?#]|$)/i.test(String(url || ""));
  }
}

function researchSearchImpact(result = {}, query = "", index = 0, focusKeywords = []) {
  const url = result.url || "";
  const authority = researchAuthorityInfo(url);
  const body = [result.title, result.snippet, url, query].filter(Boolean).join(" ");
  const reasons = [];
  let score = Math.max(22, 58 - index * 4);
  if (authority.score) {
    score += authority.score;
    reasons.push(authority.label);
  }
  if (/(研报|研究报告|行业研究|行业周报|策略|深度|专题|券商|证券|投行|纪要|白皮书|industry\s+report|research\s+report)/i.test(body)) {
    score += 14;
    reasons.push("研报/专业研究特征");
  }
  if (researchIsPdfUrl(url) || /\bPDF\b/i.test(body)) {
    score += 8;
    reasons.push("PDF/报告格式");
  }
  if (/(2026|最新|近期|本周|本月|今日|周报|月报|二季度|Q2|上半年|半年报|策略会|中期策略)/i.test(body)) {
    score += 9;
    reasons.push("近期线索");
  }
  if (/(新业态|新产品|新品|新应用|新场景|持续高成长|市场拓展|政策支持|产业建设|景气上行|景气度爆满|供不应求|价格上行|订单|合同负债|库存去化|资本开支|new\s+(?:business|product|application|market)|policy\s+support|capex|backlog|supply\s+shortage)/i.test(body)) {
    score += 8;
    reasons.push("命中调研方向");
  }
  const matchedKeywords = focusKeywords.filter((keyword) => keyword && body.toLowerCase().includes(keyword.toLowerCase()));
  if (matchedKeywords.length) {
    score += Math.min(12, matchedKeywords.length * 6);
    reasons.push(`命中主题：${matchedKeywords.slice(0, 2).join("、")}`);
  }
  if (!authority.score && /(博客|论坛|股吧|个人|自媒体)/i.test(body)) {
    score -= 18;
    reasons.push("非一手专业来源，降权");
  }
  return {
    impactScore: Math.max(0, Math.min(100, Math.round(score))),
    impactReasons: reasons.length ? reasons : ["搜索排序靠前"]
  };
}

async function fetchResearchUrlSource(url, force = false, options = {}) {
  const normalized = normalizeResearchUrl(url);
  const type = options.type || "url";
  const sourceKind = options.sourceKind || (type === "discovered-url" ? "自动发现正文" : "手动链接");
  const impactFields = researchSourceImpactFields({ ...options, sourceKind });
  if (!normalized) {
    return {
      type,
      url: String(url || ""),
      title: "无效链接",
      status: "failed",
      reason: "链接不是有效的 http/https URL",
      charCount: 0,
      textSample: "",
      ...impactFields
    };
  }
  try {
    if (researchIsPdfUrl(normalized)) {
      const text = await cachedPdfText(normalized, force, WEB_CONTEXT_TTL, { first: 1, last: 18 });
      return {
        type,
        url: normalized,
        title: options.title || researchTitleFromUrl(normalized),
        status: text && text.length >= 80 ? "ok" : "empty",
        reason: text && text.length >= 80 ? "" : "PDF 文本过短，可能是扫描件或加密文件",
        charCount: text.length,
        textSample: trimResearchText(text),
        ...impactFields
      };
    }
    const html = await cachedPublicText(normalized, force, WEB_CONTEXT_TTL);
    const title = htmlTitle(html) || options.title || normalized;
    const text = researchTextFromHtml(html);
    const blocked =
      /请在微信客户端打开|访问过于频繁|环境异常|验证|captcha|enable JavaScript/i.test(text) && text.length < 500;
    if (!text || text.length < 80 || blocked) {
      return {
        type,
        url: normalized,
        title,
        status: "empty",
        reason: blocked ? "页面可能要求验证或客户端环境，未抓到正文" : "页面正文过短，可能是动态渲染或被拦截",
        charCount: text.length,
        textSample: trimResearchText(text),
        ...impactFields
      };
    }
    return {
      type,
      url: normalized,
      title,
      status: "ok",
      reason: "",
      charCount: text.length,
      textSample: trimResearchText(text),
      ...impactFields
    };
  } catch (error) {
    return {
      type,
      url: normalized,
      title: options.title || normalized,
      status: "failed",
      reason: error.message,
      charCount: 0,
      textSample: "",
      ...impactFields
    };
  }
}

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

function buildResearchAnalysisContext(input, sources, searches) {
  let remaining = RESEARCH_TOTAL_TEXT_LIMIT;
  const normalizedSources = [];
  for (const source of sources) {
    const textSample = trimResearchText(source.textSample || "", Math.min(RESEARCH_SOURCE_TEXT_LIMIT, Math.max(0, remaining)));
    if (textSample) remaining -= textSample.length;
    normalizedSources.push({
      type: source.type || "unknown",
      sourceKind: source.sourceKind || "",
      title: source.title || "",
      url: source.url || "",
      status: source.status || "unknown",
      reason: source.reason || "",
      impactScore: source.impactScore == null ? null : source.impactScore,
      impactReasons: Array.isArray(source.impactReasons) ? source.impactReasons : [],
      charCount: source.charCount || 0,
      textSample
    });
  }
  return {
    generatedAt: new Date().toISOString(),
    task: "汇总专业研报/公告/行业资料，找出当前景气行业和相关标的",
    focus: input.focus || "",
    autoDiscover: Boolean(input.autoDiscover),
    discoveryMethod: input.autoDiscover
      ? "系统自动搜索近期高影响力专业资料；影响力分是来源权威、研报特征、近期性、搜索排序和主题命中度的代理分，不是公开阅读量。"
      : "用户输入资料为主，关键词搜索摘要为补充线索。",
    investigationFramework: RESEARCH_DIRECTION_FRAMEWORK,
    sourceRules: [
      "公司公告、交易所/SEC、公司 IR、行业协会、政府统计、券商/投行研报和可信财经媒体优先。",
      "调研方向参考三条主线：生活/产品入口看新业态、新产品、新应用和市场拓展；专业资料入口看财报、调研、交流和投研资料中的景气上行、拐点和爆满；新闻/政策入口看政策扶持、产业建设和公司发展。",
      "优秀标的需要尽量同时满足：持续高成长、持续出新品、持续拓市场、产品出现新应用场景、符合产业趋势且存在供不应求或卖方市场迹象。",
      "impactScore 只是资料优先级代理分，不代表真实阅读数、买方覆盖度或结论可信度。",
      "搜索摘要只能作为线索；没有正文或多源印证时必须降级为待验证。",
      "不得补充未出现在输入资料中的事实、标的或数字。"
    ],
    sources: normalizedSources,
    searches: (searches || []).map((search) => ({
      query: search.query || "",
      url: search.url || "",
      resultCount: Array.isArray(search.results) ? search.results.length : 0,
      error: search.error || ""
    }))
  };
}

module.exports = {
  RESEARCH_AUTHORITY_DOMAINS,
  RESEARCH_DIRECTION_FRAMEWORK,
  researchAnalysisResponseSchema,
  normalizeResearchUrl,
  researchUrlInputItems,
  parseResearchUrls,
  parseResearchKeywords,
  decodeJsLikeString,
  htmlMetaContent,
  htmlTitle,
  researchTextFromHtml,
  trimResearchText,
  researchUrlHost,
  researchAuthorityInfo,
  researchSourceImpactFields,
  researchTitleFromUrl,
  researchIsPdfUrl,
  researchSearchImpact,
  fetchResearchUrlSource,
  researchSearchQueries,
  fetchResearchSearchSources,
  buildResearchAnalysisContext
};
