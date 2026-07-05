const {
  RESEARCH_SOURCE_TEXT_LIMIT,
  RESEARCH_TOTAL_TEXT_LIMIT
} = require("../../config/serviceSettings");
const extraction = require("./sourceExtraction");
const discovery = require("./discovery");
const { trimResearchText } = extraction;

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
  ...extraction,
  RESEARCH_DIRECTION_FRAMEWORK,
  researchAnalysisResponseSchema,
  ...discovery,
  buildResearchAnalysisContext
};
