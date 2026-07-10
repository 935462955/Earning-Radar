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
    name: "专业数据入口",
    question: "从财报、调研、交流、投研、券商个股/行业数据、交易所公告和行业数据库看，哪些行业处于景气上行、拐点或爆满。",
    positiveSignals: ["营收/利润加速", "订单/合同负债增长", "供不应求", "价格上行", "库存去化", "资本开支扩张"],
    sourceHints: ["财报", "业绩说明会", "投资者关系活动记录", "券商研报", "券商个股/行业数据", "行业协会数据", "交易所公告"]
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
  const criteriaScores = {
    type: "object",
    additionalProperties: false,
    required: ["industryHeat", "earningsGrowth", "growthDurability", "valuation", "supplyDemand"],
    properties: {
      industryHeat: { type: "number" },
      earningsGrowth: { type: "number" },
      growthDurability: { type: "number" },
      valuation: { type: "number" },
      supplyDemand: { type: "number" }
    }
  };
  const criteriaEvidence = {
    type: "object",
    additionalProperties: false,
    required: ["industryHeat", "earningsGrowth", "growthDurability", "valuation", "supplyDemand"],
    properties: {
      industryHeat: stringArray,
      earningsGrowth: stringArray,
      growthDurability: stringArray,
      valuation: stringArray,
      supplyDemand: stringArray
    }
  };
  const leaderValidationCheck = {
    type: "object",
    additionalProperties: false,
    required: ["key", "label", "status", "score", "summary", "evidence", "missingEvidence", "risks"],
    properties: {
      key: { type: "string" },
      label: { type: "string" },
      status: { type: "string" },
      score: { type: "number" },
      summary: { type: "string" },
      evidence: stringArray,
      missingEvidence: stringArray,
      risks: stringArray
    }
  };
  const leaderValidation = {
    type: "object",
    additionalProperties: false,
    required: ["score", "level", "summary", "checks", "redFlags", "missingEvidence"],
    properties: {
      score: { type: "number" },
      level: { type: "string" },
      summary: { type: "string" },
      checks: {
        type: "array",
        items: leaderValidationCheck
      },
      redFlags: stringArray,
      missingEvidence: stringArray
    }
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
          required: [
            "industry",
            "heatScore",
            "trend",
            "confidence",
            "penetrationView",
            "inflectionSignals",
            "bottleneckSegments",
            "exclusionRedFlags",
            "evidence",
            "drivers",
            "risks",
            "relatedTargets"
          ],
          properties: {
            industry: { type: "string" },
            heatScore: { type: "number" },
            trend: { type: "string" },
            confidence: { type: "string" },
            penetrationView: { type: "string" },
            inflectionSignals: stringArray,
            bottleneckSegments: stringArray,
            exclusionRedFlags: stringArray,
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
          required: [
            "name",
            "symbol",
            "market",
            "industry",
            "score",
            "recommendationLevel",
            "logic",
            "criteriaScores",
            "criteriaEvidence",
            "leaderValidation",
            "valuationView",
            "growthView",
            "supplyDemandView",
            "evidenceLevel",
            "missingEvidence",
            "evidence",
            "risks",
            "sourceUrls"
          ],
          properties: {
            name: { type: "string" },
            symbol: { type: "string" },
            market: { type: "string" },
            industry: { type: "string" },
            score: { type: "number" },
            recommendationLevel: { type: "string" },
            logic: { type: "string" },
            criteriaScores,
            criteriaEvidence,
            leaderValidation,
            valuationView: { type: "string" },
            growthView: { type: "string" },
            supplyDemandView: { type: "string" },
            evidenceLevel: { type: "string" },
            missingEvidence: stringArray,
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

function researchPlanResponseSchema() {
  const stringArray = {
    type: "array",
    items: { type: "string" }
  };
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "summary",
      "researchGoal",
      "searchTopics",
      "sourcePlan",
      "validationChecklist",
      "risks",
      "userConfirmationQuestion"
    ],
    properties: {
      summary: { type: "string" },
      researchGoal: { type: "string" },
      searchTopics: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "rationale", "queries", "expectedEvidence", "priority"],
          properties: {
            name: { type: "string" },
            rationale: { type: "string" },
            queries: stringArray,
            expectedEvidence: stringArray,
            priority: { type: "string" }
          }
        }
      },
      sourcePlan: stringArray,
      validationChecklist: stringArray,
      risks: stringArray,
      userConfirmationQuestion: { type: "string" }
    }
  };
}

function researchVerificationResponseSchema() {
  const stringArray = {
    type: "array",
    items: { type: "string" }
  };
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "status",
      "summary",
      "coverage",
      "missingQueries",
      "evidenceQuality",
      "issues",
      "recommendation"
    ],
    properties: {
      status: {
        type: "string",
        enum: ["pass", "needs_more_research", "insufficient"]
      },
      summary: { type: "string" },
      coverage: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["direction", "status", "evidence", "gaps"],
          properties: {
            direction: { type: "string" },
            status: { type: "string" },
            evidence: stringArray,
            gaps: stringArray
          }
        }
      },
      missingQueries: stringArray,
      evidenceQuality: stringArray,
      issues: stringArray,
      recommendation: { type: "string" }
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
      freshnessStatus: source.freshnessStatus || "",
      freshnessNote: source.freshnessNote || "",
      impactScore: source.impactScore == null ? null : source.impactScore,
      impactReasons: Array.isArray(source.impactReasons) ? source.impactReasons : [],
      charCount: source.charCount || 0,
      textSample
    });
  }
  return {
    generatedAt: new Date().toISOString(),
    task: "汇总公告、财报、券商数据、行业数据、政策新闻和研报等多源资料，找出当前景气行业和相关标的",
    focus: input.focus || "",
    autoDiscover: Boolean(input.autoDiscover),
    lookbackDays: input.lookbackDays || null,
    timeWindow: input.timeWindow || null,
    discoveryMethod: input.autoDiscover
      ? "系统自动搜索近期高影响力多源资料；影响力分是来源权威、专业/数据特征、近期性、搜索排序和主题命中度的代理分，不是公开阅读量。"
      : "用户输入资料为主，关键词搜索摘要为补充线索。",
    plan: input.plan || null,
    investigationFramework: RESEARCH_DIRECTION_FRAMEWORK,
    targetSelectionCard: [
      "targets 是后续研究标的全集，不是买入建议；其中既可以包含有低估证据的重点研究候选，也可以包含估值未确认或不低估、但公司级景气证据成立的观察标的。",
      "推荐标的应尽量同时满足：所处行业景气、业绩涨幅大、预计增长可持续、价值相对低估、产品供不应求或卖方市场。",
      "必须主动寻找低估候选：每个高景气赛道优先保留估值相对合理或低估、仍有业绩/订单/供需证据的二线、滞涨或细分瓶颈标的。高估值龙头可以作为产业锚点或观察标的，但不得替代低估候选。",
      "必须拆开判断五项：industryHeat、earningsGrowth、growthDurability、valuation、supplyDemand，分别给 0-100 分和证据。",
      "价值低估是硬约束之一：valuation>=60 且有估值证据的标的才可写成低估候选或重点研究；valuation<55 的标的 recommendationLevel 必须明确写成“高景气观察/产业锚，估值未确认或不低估”。",
      "不得因为 valuation 低或估值证据缺失而把已有公司级证据的标的从 targets 删除；应保留该标的、降低 valuation/score，并将 recommendationLevel 明确写为高景气观察或产业锚。只有输入资料中没有任何可识别上市公司及其来源线索时，targets 才允许为空。",
      "总分必须受估值约束：valuation<40 时 score 不得超过 60；valuation<55 时 score 不得超过 70，除非 recommendationLevel 明确表明该标的是非低估观察标的。不要用行业热度抵消估值缺口。",
      "还必须按十倍股启动初期七项验证输出 leaderValidation.checks：1 业绩超高增速且主业驱动；2 新产品/新市场/决定性利好；3 业务具备现象级想象力和大天花板；4 财报/调研出现满产、排队、溢价、合同负债、产能利用率等供需硬信号；5 逻辑经得起计算器测算；6 管理层增持/减持验证；7 机构偏好、股东户数、研报覆盖和盈利预测趋势。",
      "赛道层优先判断渗透率 5%-25% 的甜蜜点，并寻找技术拐点、市场拐点、需求拐点、价格拐点；渗透率过低、成熟红海、产能持续扩张且需求萎缩、只有题材无落地产品要降级或列入 redFlags。",
      "细分环节优先找扩产周期长、认证壁垒高、需求刚性、可量化测算的中游设备/材料/核心零部件；下游价格战和上游强周期要写清风险。",
      "价值低估需要估值或财务证据，例如 PE/PB/PS/EV/EBITDA/PEG、历史估值分位、同业比较、现金流收益率、利润与市值匹配度；没有估值证据则 valuation 必须偏低并写入 missingEvidence。",
      "供不应求需要明确证据，例如供给偏紧、产能满载、交付周期拉长、排产饱满、库存紧张、产品涨价、配额供应、订单超过产能。仅有需求增加/需求改善不能等同供不应求，只能作为较弱供需线索。",
      "增长可持续需要后续订单、合同负债、产能扩张、新品放量、价格趋势、行业周期、客户扩展或管理层指引等证据；只有单期业绩暴增必须降级。",
      "如果某个标的缺少任一关键证据，不要强行推荐为高确定性；应降低 score/recommendationLevel，并在 missingEvidence 和 leaderValidation.missingEvidence 写清需要补查什么。",
      "一票否决或高风险要写入 leaderValidation.redFlags：合同负债不涨且产成品存货暴增、主业靠一次性收益、同行短期大扩产、实控人/高管大额减持、市值过大导致十倍空间不足、缺少头部客户长期定点、只有概念未批量供货。"
    ],
    sourceRules: [
      "可用来源包括但不限于：公司公告/财报/IR、交易所/SEC/巨潮、东方财富/同花顺/雪球等个股与估值数据、行业协会/政府统计、券商/投行研报、可信财经媒体、政策原文、招投标和项目建设信息。",
      "调研方向参考三条主线：生活/产品入口看新业态、新产品、新应用和市场拓展；专业数据入口看财报、调研、交流、投研、券商个股/行业数据和行业数据库中的景气上行、拐点和爆满；新闻/政策入口看政策扶持、产业建设和公司发展。",
      "优秀标的需要尽量同时满足：持续高成长、持续出新品、持续拓市场、产品出现新应用场景、符合产业趋势且存在供不应求或卖方市场迹象。",
      "自动发现时不能只返回高估值全球龙头；必须围绕每个高景气方向额外寻找低估、滞涨、二线龙头、估值分位较低或市值利润匹配度更好的候选，并把高估值龙头与低估候选分清楚。",
      "如果 autoDiscover 为 true，必须优先围绕 timeWindow 内的近期资料归纳，过时资料只能作为背景。",
      "source.freshnessStatus=background 的资料不得单独支撑当前景气、供不应求、估值低估或推荐候选结论；必须用 current 资料补证。",
      "impactScore 只是资料优先级代理分，不代表真实阅读数、买方覆盖度或结论可信度。",
      "搜索摘要只能作为线索；没有正文或多源印证时必须降级为待验证。",
      "不得补充未出现在输入资料中的事实、标的或数字；缺证据时明确列缺口，不要编造 PE、订单、份额、产能利用率、股东人数或管理层增持。"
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
  researchPlanResponseSchema,
  researchVerificationResponseSchema,
  ...discovery,
  buildResearchAnalysisContext
};
