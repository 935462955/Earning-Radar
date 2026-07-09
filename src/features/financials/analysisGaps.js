const { LEADER_CHECKS } = require("./leaderValidation");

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

function collectGapTexts({ analysis = {}, structuralLeaderValidation = {} }) {
  const texts = [
    ...arrayValues(analysis.gapReview?.remainingGaps),
    ...arrayValues(analysis.gapReview?.nextQueries),
    ...arrayValues(analysis.dataQuality),
    ...arrayValues(analysis.watchItems),
    ...arrayValues(analysis.leaderValidation?.missingEvidence),
    ...arrayValues(analysis.leaderValidation?.redFlags),
    ...arrayValues(structuralLeaderValidation?.missingEvidence),
    ...arrayValues(structuralLeaderValidation?.watchItems),
    ...arrayValues(structuralLeaderValidation?.killSwitches)
  ];
  for (const item of arrayValues(analysis.leaderValidation?.checks)) {
    texts.push(item.summary);
    texts.push(...arrayValues(item.missingEvidence));
    texts.push(...arrayValues(item.risks));
  }
  for (const item of arrayValues(structuralLeaderValidation?.checks)) {
    texts.push(item.summary);
    texts.push(...arrayValues(item.missingEvidence));
    texts.push(...arrayValues(item.risks));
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

function buildFinancialAnalysisGapPlan({ financials = {}, profile = {}, analysis = {}, structuralLeaderValidation = {}, usedQueries = [] } = {}) {
  const gapTexts = collectGapTexts({ analysis, structuralLeaderValidation });
  const categories = categoriesFromGaps(gapTexts);
  const alreadyUsed = new Set(usedQueries.map((query) => query.toLowerCase()));
  const queries = unique(
    categories.flatMap((category) => queryForCategory(category, financials, profile))
  ).filter((query) => !alreadyUsed.has(query.toLowerCase())).slice(0, 10);
  const status = gapTexts.length && queries.length ? "needs_supplement" : gapTexts.length ? "no_new_queries" : "complete";
  return {
    status,
    shouldSearch: status === "needs_supplement",
    categories: categories.map((item) => ({ key: item.key, label: item.label })),
    remainingGaps: gapTexts.slice(0, 18),
    queries,
    summary:
      status === "needs_supplement"
        ? `识别到 ${categories.length} 类证据缺口，准备补搜 ${queries.length} 条查询。`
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
