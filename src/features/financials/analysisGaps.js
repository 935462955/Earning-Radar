const { LEADER_CHECKS } = require("./leaderValidation");
const { buildIndustryResearchPlan } = require("../analysis/industryAdapters");

const DEFAULT_GAP_QUERY_LIMIT = Math.max(
  8,
  Math.min(24, Number(process.env.FINANCIAL_ANALYSIS_GAP_QUERY_LIMIT || 14) || 14)
);

const GAP_CATEGORY_RULES = [
  {
    key: "valuation",
    label: "估值低估",
    pattern: /估值|低估|PE|PB|PS|PEG|EV\/EBITDA|市盈率|市净率|市销率|历史分位|同业|现金流收益率|利润与市值/i
  },
  {
    key: "supplyDemand",
    label: "供需瓶颈",
    pattern: /供不应求|供需|满产|排产|交付|交期|涨价|价格|配额|产能|订单|库存|合同负债|预收|客户预付|卖方市场/i
  },
  {
    key: "management",
    label: "管理层验证",
    pattern: /管理层|高管|实控人|董事|增持|减持|回购|股权激励|锁定期/i
  },
  {
    key: "institutional",
    label: "机构与筹码",
    pattern: /机构|北向|公募|社保|基金|持仓|股东户数|筹码|调研频次|研报覆盖|盈利预测|目标价|上修/i
  },
  {
    key: "productMarket",
    label: "新品/新市场",
    pattern: /新品|新产品|新市场|海外|国产替代|客户|认证|专利|壁垒|垄断|寡头|定价权|替代风险|竞争对手|市场份额|市占率/i
  },
  {
    key: "industryCeiling",
    label: "赛道天花板",
    pattern: /行业|天花板|渗透率|市场空间|景气|周期|竞争格局|资本开支|需求|供给/i
  },
  {
    key: "macroPolicy",
    label: "宏观政策",
    pattern: /宏观|政策|货币|利率|LPR|MLF|FRED|PMI|社融|M2|财政|国债|流动性|汇率/i
  },
  {
    key: "financialQuality",
    label: "财务质量",
    pattern: /现金流|自由现金流|应收|存货|扣非|一次性|减值|收入确认|毛利|费用|资产负债|合同负债|预收/i
  }
];

const CHECK_CATEGORY_KEYS = {
  earningsAcceleration: ["financialQuality"],
  newProductMarket: ["productMarket"],
  marketCeiling: ["industryCeiling", "macroPolicy"],
  supplyDemandBottleneck: ["supplyDemand", "industryCeiling"],
  calculatorValidation: ["financialQuality", "valuation"],
  managementValidation: ["management"],
  institutionalValidation: ["institutional", "valuation"]
};

function compactText(value, maxLength = 220) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}

function unique(values = []) {
  const seen = new Set();
  return values
    .map((value) => String(value || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((value) => {
      const key = value.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function arrayValues(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function collectChecks(validation = {}) {
  return arrayValues(validation?.checks).map((item) => ({
    key: String(item?.key || "").trim(),
    label: String(item?.label || "").trim(),
    status: String(item?.status || "").trim(),
    score: numberOrNull(item?.score),
    summary: compactText(item?.summary, 240),
    evidence: arrayValues(item?.evidence).map((entry) => compactText(entry, 220)),
    missingEvidence: arrayValues(item?.missingEvidence).map((entry) => compactText(entry, 240)),
    risks: arrayValues(item?.risks).map((entry) => compactText(entry, 220))
  })).filter((item) => item.key || item.label);
}

function checkNeedsSupplement(item = {}) {
  const status = `${item.status || ""} ${item.summary || ""}`;
  if (arrayValues(item.missingEvidence).length) return true;
  if (/缺|待验证|资料待补|补证|无法|不足|partial|missing/i.test(status)) return true;
  if (item.score != null && item.score < 70 && arrayValues(item.risks).length) return true;
  return false;
}

function collectLeaderCheckGaps({ analysis = {}, structuralLeaderValidation = {} }) {
  const aiChecks = collectChecks(analysis.leaderValidation);
  const structuralChecks = collectChecks(structuralLeaderValidation);
  const sourceChecks = aiChecks.length ? aiChecks : structuralChecks;
  const byKey = new Map();
  for (const item of sourceChecks) {
    if (!checkNeedsSupplement(item)) continue;
    const key = item.key || item.label;
    const checkDef = LEADER_CHECKS.find((entry) => entry.key === key) || {};
    const gaps = unique([
      ...arrayValues(item.missingEvidence),
      ...arrayValues(item.risks).filter((entry) => /缺|不足|无法|待|风险|压力|背离|下滑|减持|竞争|库存|应收/i.test(entry)),
      !arrayValues(item.missingEvidence).length && item.score != null && item.score < 70 ? item.summary : ""
    ]).slice(0, 6);
    if (!gaps.length) continue;
    byKey.set(key, {
      key,
      label: item.label || checkDef.label || key,
      status: item.status || "",
      score: item.score,
      summary: item.summary,
      gaps,
      categoryKeys: CHECK_CATEGORY_KEYS[key] || categoriesFromGaps(gaps).map((entry) => entry.key)
    });
  }
  return [...byKey.values()];
}

function collectGapTexts({ analysis = {}, structuralLeaderValidation = {} }) {
  const hasAiLeaderChecks = collectChecks(analysis.leaderValidation).length > 0;
  const leaderGaps = collectLeaderCheckGaps({ analysis, structuralLeaderValidation });
  const texts = [
    ...arrayValues(analysis.gapReview?.remainingGaps),
    ...arrayValues(analysis.gapReview?.nextQueries),
    ...arrayValues(analysis.dataQuality),
    ...arrayValues(analysis.watchItems),
    ...arrayValues(analysis.leaderValidation?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.redFlags),
    ...arrayValues(analysis.leaderValidation?.businessProfile?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.keyCatalyst?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.keyCatalyst?.risks),
    ...arrayValues(analysis.leaderValidation?.marketCeilingAnalysis?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.marketCeilingAnalysis?.risks),
    ...arrayValues(analysis.leaderValidation?.supplyExpansion?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.supplyExpansion?.risks),
    ...(hasAiLeaderChecks ? [] : arrayValues(structuralLeaderValidation?.missingEvidence)),
    ...(hasAiLeaderChecks ? [] : arrayValues(structuralLeaderValidation?.watchItems)),
    ...(hasAiLeaderChecks ? [] : arrayValues(structuralLeaderValidation?.killSwitches))
  ];
  for (const item of leaderGaps) {
    texts.push(`${item.label}: ${item.summary}`);
    texts.push(...item.gaps.map((gap) => `${item.label}: ${gap}`));
  }
  return unique(texts.map((text) => compactText(text, 260))).slice(0, 40);
}

function categoriesFromGaps(gaps = []) {
  const matched = [];
  for (const rule of GAP_CATEGORY_RULES) {
    if (gaps.some((gap) => rule.pattern.test(gap))) matched.push(rule);
  }
  return matched.length ? matched : GAP_CATEGORY_RULES.slice(0, 4);
}

function companyTerms(financials = {}, profile = {}) {
  return unique([
    financials.symbol,
    profile.chineseName,
    profile.name,
    financials.name,
    profile.industry,
    profile.sector
  ]);
}

function companyQueryContext(financials = {}, profile = {}) {
  const year = new Date().getFullYear();
  const symbol = String(financials.symbol || "").trim();
  const names = unique([profile.chineseName, profile.name, financials.name]);
  const company = unique([symbol, ...names]).join(" ") || symbol || financials.name || "";
  const industry = unique([profile.sector, profile.industry]).join(" ");
  const description = String(profile.businessDescription || "").replace(/\s+/g, " ").slice(0, 120);
  return {
    year,
    isCn: financials.market === "cn",
    symbol,
    company,
    industry,
    description,
    topic: industry || description || company
  };
}

function queryForCategory(category, financials = {}, profile = {}) {
  const year = new Date().getFullYear();
  const [symbol, ...nameParts] = companyTerms(financials, profile);
  const name = unique([symbol, ...nameParts]).join(" ");
  const industry = unique([profile.sector, profile.industry]).join(" ");
  const isCn = financials.market === "cn";
  const cnName = name || financials.symbol || financials.name || "";
  const usName = name || financials.symbol || financials.name || "";
  const table = {
    valuation: isCn
      ? [
        `${cnName} 估值 PE PB PS PEG 历史分位 同业比较 ${year}`,
        `${cnName} ${industry} 估值 中枢 市盈率 市净率 研报 ${year}`
      ]
      : [
        `${usName} valuation PE PS EV EBITDA PEG peer comparison ${year}`,
        `${usName} valuation multiple historical percentile analyst report ${year}`
      ],
    supplyDemand: isCn
      ? [
        `${cnName} 调研 订单 满产 供不应求 涨价 交付周期 ${year}`,
        `${cnName} 合同负债 预收款 产能利用率 库存 客户 ${year}`
      ]
      : [
        `${usName} earnings call demand supply shortage pricing backlog capacity ${year}`,
        `${usName} investor relations inventory backlog supply constraint customer demand ${year}`
      ],
    management: isCn
      ? [
        `${cnName} 高管 增持 减持 回购 股权激励 公告 ${year}`,
        `${cnName} 实控人 董监高 持股变动 锁定期 ${year}`
      ]
      : [
        `${usName} insider buying selling buyback executive ownership ${year}`,
        `${usName} management ownership share repurchase insider transactions ${year}`
      ],
    institutional: isCn
      ? [
        `${cnName} 机构持仓 北向 公募 社保 股东户数 调研 ${year}`,
        `${cnName} 盈利预测 上修 研报覆盖 股东人数 ${year}`
      ]
      : [
        `${usName} institutional ownership analyst estimate revisions holders ${year}`,
        `${usName} analyst coverage earnings estimate revisions institutional holders ${year}`
      ],
    productMarket: isCn
      ? [
        `${cnName} 新产品 新市场 客户认证 国产替代 专利 壁垒 ${year}`,
        `${cnName} 市场份额 竞争格局 定价权 主要客户 ${year}`
      ]
      : [
        `${usName} new product new market customer certification moat pricing power ${year}`,
        `${usName} market share competitors customer concentration patents ${year}`
      ],
    industryCeiling: isCn
      ? [
        `${industry || cnName} 行业 渗透率 市场空间 景气 天花板 ${year}`,
        `${industry || cnName} 行业 订单 价格 库存 供需 资本开支 ${year}`
      ]
      : [
        `${industry || usName} industry penetration market size demand pricing supply ${year}`,
        `${industry || usName} industry outlook capex inventory cycle ${year}`
      ],
    macroPolicy: isCn
      ? [
        `中国 ${industry || cnName} 政策 支持 产业 需求 ${year}`,
        `中国 货币政策 LPR 社融 M2 PMI 最新 ${year}`
      ]
      : [
        `United States macro policy interest rates PMI industry demand ${year}`,
        `${industry || usName} macro policy regulation demand outlook ${year}`
      ],
    financialQuality: isCn
      ? [
        `${cnName} 财报 现金流 应收 存货 合同负债 毛利率 风险 ${year}`,
        `${cnName} 年报 季报 扣非 一次性收益 减值 收入确认 ${year}`
      ]
      : [
        `${usName} 10-Q cash flow receivables inventory gross margin revenue recognition ${year}`,
        `${usName} annual report risk factors impairment customer concentration ${year}`
      ]
  };
  return table[category.key] || [];
}

function queryForLeaderCheck(checkGap = {}, financials = {}, profile = {}) {
  const { year, isCn, symbol, company, industry, topic } = companyQueryContext(financials, profile);
  const name = company || symbol || "";
  const table = {
    earningsAcceleration: isCn
      ? [
        `${name} 财报 扣非净利润 经营现金流 毛利率 主业增长 ${year}`,
        `${name} 业绩说明会 营收 净利润 主业 订单 ${year}`
      ]
      : [
        `${name} earnings report revenue net income operating cash flow gross margin main business ${year}`,
        `${name} earnings call revenue profit cash flow guidance backlog ${year}`
      ],
    newProductMarket: isCn
      ? [
        `${name} 新产品 新市场 国产替代 大客户认证 批量供货 ${year}`,
        `${name} 公告 调研 新品 放量 订单 客户 ${year}`
      ]
      : [
        `${name} new product new market customer certification volume shipment order ${year}`,
        `${name} investor relations new products customer adoption market expansion ${year}`
      ],
    marketCeiling: isCn
      ? [
        `${topic} 市场空间 渗透率 行业规模 竞争格局 ${year}`,
        `${topic} 政策 产业趋势 下游需求 天花板 ${year}`
      ]
      : [
        `${topic} market size penetration rate industry outlook competitive landscape ${year}`,
        `${topic} policy demand growth total addressable market ${year}`
      ],
    supplyDemandBottleneck: isCn
      ? [
        `${name} 满产 排产 交付周期 涨价 供不应求 合同负债 ${year}`,
        `${topic} 价格 库存 供需 产能利用率 订单 ${year}`
      ]
      : [
        `${name} full capacity backlog lead time price increase supply shortage ${year}`,
        `${topic} pricing inventory supply demand utilization backlog ${year}`
      ],
    calculatorValidation: isCn
      ? [
        `${name} 产能 单价 毛利率 市占率 收入拆分 ${year}`,
        `${name} 盈利预测 产能利用率 订单金额 毛利率 ${year}`
      ]
      : [
        `${name} capacity ASP gross margin market share revenue breakdown ${year}`,
        `${name} analyst model capacity utilization order value margin ${year}`
      ],
    managementValidation: isCn
      ? [
        `${name} 高管 增持 减持 回购 股权激励 实控人 公告 ${year}`,
        `${symbol || name} 董监高 持股变动 回购 股权激励 cninfo ${year}`
      ]
      : [
        `${name} insider buying selling buyback executive ownership stock based compensation ${year}`,
        `${name} proxy insider transactions share repurchase management ownership ${year}`
      ],
    institutionalValidation: isCn
      ? [
        `${name} 股东人数 机构持仓 北向 公募 社保 调研 ${year}`,
        `${name} 盈利预测 上修 研报覆盖 机构调研 ${year}`
      ]
      : [
        `${name} institutional ownership analyst estimate revisions holders ${year}`,
        `${name} analyst coverage earnings estimate revisions institutional holders ${year}`
      ]
  };
  return table[checkGap.key] || [];
}

function queryForIndustryResearch(financials = {}, profile = {}, researchPlan = {}) {
  const { year, isCn, symbol, company, industry, topic } = companyQueryContext(financials, profile);
  const name = company || symbol || "";
  const classification = researchPlan.classification || {};
  const adapterIndustry = classification.primaryIndustry || industry || topic;
  const metrics = unique(researchPlan.keyMetrics || []).slice(0, 4).join(" ");
  if (isCn) {
    return [
      `${name} 年报 主营产品 收入构成 业务分部 靠什么赚钱 ${year}`,
      `${name} 公告 投资者关系 最新产品 新市场 新技术 量产 收入 ${year}`,
      `${name} ${adapterIndustry} 市场规模 渗透率 市场份额 竞争格局 ${year}`,
      `${name} 核心产品 产能 扩产 项目建设 客户认证 良率 达产周期 ${year}`,
      `${adapterIndustry || topic} 供需 产能建设周期 有效产能 扩产计划 ${year}`,
      `${name} ${metrics} ${year}`
    ];
  }
  return [
    `${name} annual report revenue segments main products how company makes money ${year}`,
    `${name} investor relations new product new market technology commercialization volume production ${year}`,
    `${name} ${adapterIndustry} TAM penetration market share competitive landscape ${year}`,
    `${name} core product capacity expansion construction qualification ramp timeline ${year}`,
    `${adapterIndustry || topic} supply demand effective capacity expansion lead time ${year}`,
    `${name} ${metrics} ${year}`
  ];
}

function categoriesForLeaderGaps(leaderGaps = []) {
  const byKey = new Map(GAP_CATEGORY_RULES.map((rule) => [rule.key, rule]));
  return leaderGaps
    .flatMap((item) => item.categoryKeys || [])
    .map((key) => byKey.get(key))
    .filter(Boolean);
}

function buildFinancialAnalysisGapPlan({
  financials = {},
  profile = {},
  analysis = {},
  structuralLeaderValidation = {},
  usedQueries = [],
  queryLimit = DEFAULT_GAP_QUERY_LIMIT
} = {}) {
  const industryResearchPlan = buildIndustryResearchPlan(financials, profile);
  const leaderGaps = collectLeaderCheckGaps({ analysis, structuralLeaderValidation });
  const gapTexts = collectGapTexts({ analysis, structuralLeaderValidation });
  const categories = unique([
    ...categoriesForLeaderGaps(leaderGaps),
    ...categoriesFromGaps(gapTexts)
  ].map((item) => item.key)).map((key) => GAP_CATEGORY_RULES.find((item) => item.key === key)).filter(Boolean);
  const alreadyUsed = new Set(usedQueries.map((query) => query.toLowerCase()));
  const industryQueries = queryForIndustryResearch(financials, profile, industryResearchPlan);
  const leaderQueries = leaderGaps.flatMap((item) => queryForLeaderCheck(item, financials, profile));
  const categoryQueries = categories.flatMap((category) => queryForCategory(category, financials, profile));
  const queries = unique(
    [...industryQueries, ...leaderQueries, ...categoryQueries]
  ).filter((query) => !alreadyUsed.has(query.toLowerCase())).slice(0, queryLimit);
  const status = gapTexts.length && queries.length ? "needs_supplement" : gapTexts.length ? "no_new_queries" : "complete";
  const labeledLeaderGaps = leaderGaps.flatMap((item) => item.gaps.map((gap) => `${item.label}: ${gap}`));
  const remainingGaps = unique([...labeledLeaderGaps, ...gapTexts]).slice(0, 24);
  return {
    status,
    shouldSearch: status === "needs_supplement",
    categories: categories.map((item) => ({ key: item.key, label: item.label })),
    industryClassification: industryResearchPlan.classification,
    checksToSupplement: leaderGaps.map((item) => ({
      key: item.key,
      label: item.label,
      status: item.status,
      score: item.score,
      gaps: item.gaps.slice(0, 4)
    })),
    remainingGaps,
    queries,
    summary:
      status === "needs_supplement"
        ? `识别到 ${leaderGaps.length} 个验证项、${categories.length} 类证据缺口，准备补搜 ${queries.length} 条查询。`
        : status === "no_new_queries"
          ? "仍有证据缺口，但没有新的可执行查询。"
          : "未识别到需要补搜的关键缺口。",
    requiredChecks: LEADER_CHECKS.map((item) => `${item.label}(${item.key})`)
  };
}

module.exports = {
  GAP_CATEGORY_RULES,
  buildFinancialAnalysisGapPlan
};
