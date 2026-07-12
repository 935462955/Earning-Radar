const path = require("node:path");
const { URL } = require("node:url");

const { cachedPdfText } = require("../../clients/pdf");
const { cachedPublicText } = require("../../clients/web");
const {
  WEB_CONTEXT_TTL,
  RESEARCH_SOURCE_TEXT_LIMIT
} = require("../../config/serviceSettings");
const { decodeHtmlEntities, textFromHtmlFragment } = require("../../core/htmlText");
const { finiteOrNull } = require("../../core/number");

const RESEARCH_AUTHORITY_DOMAINS = [
  ["pdf.dfcfw.com", 28, "东方财富研报 PDF"],
  ["emweb.securities.eastmoney.com", 26, "东方财富个股/行业数据"],
  ["data.eastmoney.com", 24, "东方财富数据"],
  ["eastmoney.com", 22, "东方财富"],
  ["cls.cn", 22, "财联社"],
  ["stcn.com", 22, "证券时报"],
  ["cnstock.com", 21, "上海证券报"],
  ["cs.com.cn", 21, "中国证券报"],
  ["sse.com.cn", 25, "上交所"],
  ["szse.cn", 25, "深交所"],
  ["cninfo.com.cn", 25, "巨潮资讯"],
  ["sec.gov", 25, "SEC"],
  ["hkexnews.hk", 24, "港交所"],
  ["gov.cn", 25, "中国政府网"],
  ["miit.gov.cn", 25, "工信部"],
  ["ndrc.gov.cn", 25, "发改委"],
  ["pbc.gov.cn", 24, "中国人民银行"],
  ["stats.gov.cn", 24, "国家统计局"],
  ["mof.gov.cn", 24, "财政部"],
  ["csrc.gov.cn", 24, "证监会"],
  ["finance.sina.com.cn", 16, "新浪财经"],
  ["xueqiu.com", 15, "雪球"],
  ["10jqka.com.cn", 16, "同花顺"],
  ["iwencai.com", 16, "同花顺问财"],
  ["yicai.com", 18, "第一财经"]
];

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
  // Only score what the search engine actually returned. Including `query` here
  // makes every result appear to match recency, valuation and topic terms that
  // were present in the query, even when the result is about something else.
  const body = [result.title, result.snippet, url].filter(Boolean).join(" ");
  const reasons = [];
  let score = Math.max(22, 58 - index * 4);
  if (authority.score) {
    score += authority.score;
    reasons.push(authority.label);
  }
  if (/(研报|研究报告|行业研究|行业周报|策略|深度|专题|券商|证券|投行|纪要|白皮书|industry\s+report|research\s+report)/i.test(body)) {
    score += 14;
    reasons.push("券商/专业研究特征");
  }
  if (/(公告|财报|年报|半年报|季报|业绩预告|业绩快报|投资者关系|调研|交流|IR|10-K|10-Q|8-K|annual\s+report|earnings)/i.test(body)) {
    score += 13;
    reasons.push("公司公告/财报/IR");
  }
  if (/(PE|PB|PS|PEG|EV\/EBITDA|估值|市盈率|市净率|市销率|历史分位|同业比较|市值|净利润|现金流收益率|valuation)/i.test(body)) {
    score += 12;
    reasons.push("估值/个股数据");
  }
  if (/(行业数据|价格指数|库存|产能|产能利用率|出货|销量|订单|合同负债|招标|中标|price\s+index|inventory|capacity|shipment|backlog)/i.test(body)) {
    score += 12;
    reasons.push("行业/供需数据");
  }
  if (/(政策|通知|意见|规划|项目|补贴|工信部|发改委|财政部|统计局|央行|政府工作报告|招投标|policy|subsidy|tender)/i.test(body)) {
    score += 11;
    reasons.push("政策/项目线索");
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
    impactReasons: reasons.length ? reasons : ["搜索排序靠前"],
    matchedFocusKeywords: matchedKeywords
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


module.exports = {
  RESEARCH_AUTHORITY_DOMAINS,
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
  fetchResearchUrlSource
};
