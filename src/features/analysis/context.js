const { FINANCIAL_METRICS } = require("../financials/metrics");
const {
  sortFinancialPoints,
  financialPointLabel,
  valueObjectForAnalysis,
  metricSnapshotForAnalysis
} = require("../financials/points");
const { buildIndustryResearchPlan } = require("./industryAdapters");

const FINANCIAL_ANALYSIS_CONTRACT_VERSION = 11;

const LLM_ANALYSIS_METRIC_KEYS = [
  "revenue",
  "netIncome",
  "operatingProfit",
  "operatingCashFlow",
  "capex",
  "freeCashFlow",
  "cash",
  "contractLiabilities",
  "accountsReceivable",
  "inventory",
  "debtAssetRatio"
];

function compactAnalysisText(value, maxLength = 420) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}

function compactWebResultForAnalysis(result = {}) {
  return {
    title: compactAnalysisText(result.title, 160),
    url: result.url || "",
    snippet: compactAnalysisText(result.snippet, 260),
    source: result.source || "",
    query: compactAnalysisText(result.query, 140)
  };
}

function compactWebDocumentForAnalysis(doc = {}) {
  return {
    type: doc.type || "",
    title: compactAnalysisText(doc.title || doc.searchTitle, 180),
    url: doc.url || "",
    status: doc.status || "",
    sourceKind: doc.sourceKind || "",
    reason: compactAnalysisText(doc.reason, 180),
    query: compactAnalysisText(doc.query, 140),
    snippet: compactAnalysisText(doc.snippet, 220),
    charCount: doc.charCount || 0,
    impactScore: doc.impactScore ?? null,
    impactReasons: Array.isArray(doc.impactReasons) ? doc.impactReasons.slice(0, 4) : [],
    textSample: compactAnalysisText(doc.textSample, 900)
  };
}

function compactEvidencePackageForAnalysis(packagePayload = {}) {
  return {
    ...packagePayload,
    coverage: Array.isArray(packagePayload.coverage) ? packagePayload.coverage : [],
    failures: Array.isArray(packagePayload.failures) ? packagePayload.failures : [],
    documents: (Array.isArray(packagePayload.documents) ? packagePayload.documents : []).map((doc) => ({
      ...doc,
      textSample: compactAnalysisText(doc.textSample, 360),
      excerpts: (Array.isArray(doc.excerpts) ? doc.excerpts : []).slice(0, 6).map((excerpt) => ({
        ...excerpt,
        context: compactAnalysisText(excerpt.context, 360)
      })),
      riskExcerpts: (Array.isArray(doc.riskExcerpts) ? doc.riskExcerpts : []).slice(0, 8).map((excerpt) => ({
        ...excerpt,
        context: compactAnalysisText(excerpt.context, 420)
      }))
    }))
  };
}

function compactExternalContextSection(section = {}) {
  if (!section || typeof section !== "object") return section || {};
  return {
    ...section,
    summary: compactAnalysisText(section.summary, 520),
    monetaryPolicy: compactAnalysisText(section.monetaryPolicy, 420),
    liquidity: compactAnalysisText(section.liquidity, 420),
    demandEnvironment: compactAnalysisText(section.demandEnvironment, 420),
    riskFreeRate: compactAnalysisText(section.riskFreeRate, 300),
    cycleStage: compactAnalysisText(section.cycleStage, 520),
    ceiling: compactAnalysisText(section.ceiling, 420),
    demandDrivers: (Array.isArray(section.demandDrivers) ? section.demandDrivers : []).slice(0, 5).map((item) => compactAnalysisText(item, 240)),
    supplyConstraints: (Array.isArray(section.supplyConstraints) ? section.supplyConstraints : []).slice(0, 5).map((item) => compactAnalysisText(item, 240)),
    risks: (Array.isArray(section.risks) ? section.risks : []).slice(0, 5).map((item) => compactAnalysisText(item, 240)),
    notes: (Array.isArray(section.notes) ? section.notes : []).slice(0, 5).map((item) => compactAnalysisText(item, 220)),
    queries: (Array.isArray(section.queries) ? section.queries : []).slice(0, 18).map((item) => compactAnalysisText(item, 180)),
    failures: (Array.isArray(section.failures) ? section.failures : []).slice(0, 10).map((item) => ({
      query: compactAnalysisText(item.query, 160),
      source: compactAnalysisText(item.source, 80),
      reason: compactAnalysisText(item.reason || item.error, 220)
    })),
    gapPlan: section.gapPlan
      ? {
        summary: compactAnalysisText(section.gapPlan.summary, 260),
        categories: (Array.isArray(section.gapPlan.categories) ? section.gapPlan.categories : []).slice(0, 8),
        checksToSupplement: (Array.isArray(section.gapPlan.checksToSupplement) ? section.gapPlan.checksToSupplement : [])
          .slice(0, 8)
          .map((item) => ({
            key: compactAnalysisText(item.key, 80),
            label: compactAnalysisText(item.label, 120),
            status: compactAnalysisText(item.status, 120),
            score: item.score ?? null,
            gaps: (Array.isArray(item.gaps) ? item.gaps : []).slice(0, 4).map((gap) => compactAnalysisText(gap, 220))
          })),
        remainingGaps: (Array.isArray(section.gapPlan.remainingGaps) ? section.gapPlan.remainingGaps : [])
          .slice(0, 12)
          .map((item) => compactAnalysisText(item, 220))
      }
      : undefined,
    webResults: (Array.isArray(section.webResults) ? section.webResults : []).slice(0, 5).map(compactWebResultForAnalysis),
    documents: (Array.isArray(section.documents) ? section.documents : []).slice(0, 5).map(compactWebDocumentForAnalysis),
    moatEvidence: (Array.isArray(section.moatEvidence) ? section.moatEvidence : []).slice(0, 3).map((item) => compactAnalysisText(item, 420)),
    competitionEvidence: (Array.isArray(section.competitionEvidence) ? section.competitionEvidence : []).slice(0, 4).map((item) => compactAnalysisText(item, 240)),
    pricingEvidence: (Array.isArray(section.pricingEvidence) ? section.pricingEvidence : []).slice(0, 4).map((item) => compactAnalysisText(item, 240)),
    customerEvidence: (Array.isArray(section.customerEvidence) ? section.customerEvidence : []).slice(0, 4).map((item) => compactAnalysisText(item, 240))
  };
}

function compactExternalContextForAnalysis(externalContext = {}) {
  return {
    ...externalContext,
    macroPolicy: compactExternalContextSection(externalContext.macroPolicy),
    industryView: compactExternalContextSection(externalContext.industryView),
    companyOverride: compactExternalContextSection(externalContext.companyOverride),
    webSupplement: externalContext.webSupplement
        ? {
          generatedAt: externalContext.webSupplement.generatedAt || "",
          macroPolicy: compactExternalContextSection(externalContext.webSupplement.macroPolicy),
          industryView: compactExternalContextSection(externalContext.webSupplement.industryView),
          companyOverride: compactExternalContextSection(externalContext.webSupplement.companyOverride),
          structuredIndustryView: compactExternalContextSection(externalContext.webSupplement.structuredIndustryView)
        }
      : undefined
  };
}

function compactLeaderValidationForAnalysis(validation = {}) {
  if (!validation || typeof validation !== "object") return null;
  return {
    version: validation.version || null,
    framework: compactAnalysisText(validation.framework, 160),
    latestPeriod: compactAnalysisText(validation.latestPeriod, 80),
    score: validation.score ?? null,
    level: compactAnalysisText(validation.level, 120),
    summary: compactAnalysisText(validation.summary, 520),
    checks: (Array.isArray(validation.checks) ? validation.checks : []).map((item) => ({
      key: compactAnalysisText(item.key, 80),
      label: compactAnalysisText(item.label, 120),
      status: compactAnalysisText(item.status, 120),
      score: item.score ?? null,
      summary: compactAnalysisText(item.summary, 360),
      evidence: (Array.isArray(item.evidence) ? item.evidence : []).slice(0, 6).map((entry) => compactAnalysisText(entry, 240)),
      missingEvidence: (Array.isArray(item.missingEvidence) ? item.missingEvidence : [])
        .slice(0, 6)
        .map((entry) => compactAnalysisText(entry, 240)),
      risks: (Array.isArray(item.risks) ? item.risks : []).slice(0, 6).map((entry) => compactAnalysisText(entry, 240))
    })),
    killSwitches: (Array.isArray(validation.killSwitches) ? validation.killSwitches : []).slice(0, 8).map((entry) => compactAnalysisText(entry, 240)),
    redFlags: (Array.isArray(validation.redFlags) ? validation.redFlags : []).slice(0, 8).map((entry) => compactAnalysisText(entry, 240)),
    missingEvidence: (Array.isArray(validation.missingEvidence) ? validation.missingEvidence : [])
      .slice(0, 18)
      .map((entry) => compactAnalysisText(entry, 240)),
    evidence: (Array.isArray(validation.evidence) ? validation.evidence : []).slice(0, 18).map((entry) => compactAnalysisText(entry, 240)),
    watchItems: (Array.isArray(validation.watchItems) ? validation.watchItems : []).slice(0, 8).map((entry) => compactAnalysisText(entry, 240)),
    methodology: compactAnalysisText(validation.methodology, 520)
  };
}

function compactPerformanceForecastsForAnalysis(forecasts = []) {
  return forecasts.slice(-4).map((forecast) => ({
    period: compactAnalysisText(forecast.periodLabel, 80),
    reportDate: forecast.reportDate || "",
    noticeDate: forecast.noticeDate || "",
    type: compactAnalysisText(forecast.type, 80),
    reason: compactAnalysisText(forecast.reason, 520),
    source: compactAnalysisText(forecast.source, 160),
    metrics: Object.fromEntries(
      Object.entries(forecast.metrics || {}).map(([key, metric]) => [
        key,
        {
          label: compactAnalysisText(metric.label, 100),
          lower: metric.lower ?? null,
          upper: metric.upper ?? null,
          midpoint: metric.midpoint ?? null,
          growthLowerPct: metric.growthLower ?? null,
          growthUpperPct: metric.growthUpper ?? null,
          growthMidpointPct: metric.growthMidpoint ?? null,
          priorYearSamePeriod: metric.priorYearSamePeriod ?? null,
          content: compactAnalysisText(metric.content, 300)
        }
      ])
    )
  }));
}

function compactMinesweeperPrecheckForAnalysis(precheck = {}) {
  if (!precheck || typeof precheck !== "object") return null;
  return {
    version: precheck.version || null,
    framework: compactAnalysisText(precheck.framework, 160),
    source: compactAnalysisText(precheck.source, 180),
    methodology: compactAnalysisText(precheck.methodology, 520),
    latestPeriod: compactAnalysisText(precheck.latestPeriod, 80),
    riskScore: precheck.riskScore ?? null,
    riskLevel: compactAnalysisText(precheck.riskLevel, 80),
    summary: compactAnalysisText(precheck.summary, 520),
    ruleCounts: precheck.ruleCounts || {},
    keyFindings: (Array.isArray(precheck.keyFindings) ? precheck.keyFindings : [])
      .slice(0, 12)
      .map((entry) => compactAnalysisText(entry, 240)),
    positiveSignals: (Array.isArray(precheck.positiveSignals) ? precheck.positiveSignals : [])
      .slice(0, 10)
      .map((entry) => compactAnalysisText(entry, 240)),
    manualChecks: (Array.isArray(precheck.manualChecks) ? precheck.manualChecks : [])
      .slice(0, 14)
      .map((entry) => compactAnalysisText(entry, 240)),
    rules: (Array.isArray(precheck.rules) ? precheck.rules : []).map((item) => ({
      id: compactAnalysisText(item.id, 20),
      layer: compactAnalysisText(item.layer, 40),
      name: compactAnalysisText(item.name, 120),
      verdict: compactAnalysisText(item.verdict, 20),
      detail: compactAnalysisText(item.detail, 360),
      evidence: (Array.isArray(item.evidence) ? item.evidence : [])
        .slice(0, 4)
        .map((entry) => compactAnalysisText(entry, 220)),
      missingEvidence: (Array.isArray(item.missingEvidence) ? item.missingEvidence : [])
        .slice(0, 4)
        .map((entry) => compactAnalysisText(entry, 220))
    }))
  };
}

function stableAnalysisInputForHash(value) {
  if (Array.isArray(value)) return value.map(stableAnalysisInputForHash);
  if (!value || typeof value !== "object") return value;
  const volatileKeys = new Set(["cache", "generatedAt", "sourceUpdatedAt"]);
  return Object.keys(value)
    .sort()
    .reduce((output, key) => {
      if (volatileKeys.has(key)) return output;
      output[key] = stableAnalysisInputForHash(value[key]);
      return output;
    }, {});
}

function hasMeaningfulContext(value) {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasMeaningfulContext);
  if (typeof value === "object") {
    return Object.entries(value).some(([key, item]) => key !== "key" && hasMeaningfulContext(item));
  }
  return Boolean(value);
}

function buildFinancialAnalysisContext(financials, extras = {}) {
  const quarterlyPoints = Array.isArray(financials.quarterly) ? financials.quarterly : [];
  const annualPoints = Array.isArray(financials.annual) ? financials.annual : [];
  const metricList = Array.isArray(financials.metrics) && financials.metrics.length ? financials.metrics : FINANCIAL_METRICS;
  const sourcePoints = quarterlyPoints.length ? quarterlyPoints : annualPoints;
  const points = sortFinancialPoints(sourcePoints);
  const annual = sortFinancialPoints(annualPoints);
  const metricMap = Object.fromEntries(metricList.map((metric) => [metric.key, metric]));
  const selectedPoints = points.slice(-16);
  const performanceForecasts = compactPerformanceForecastsForAnalysis(
    Array.isArray(financials.performanceForecasts) ? financials.performanceForecasts : []
  );
  const latestForecast = performanceForecasts
    .filter((forecast) => forecast.reportDate > String(points[points.length - 1]?.date || ""))
    .at(-1);
  const periodRows = selectedPoints.map((point) => {
    const metrics = {};
    for (const key of LLM_ANALYSIS_METRIC_KEYS) {
      metrics[key] = valueObjectForAnalysis(point, key, financials, metricMap);
    }
    return {
      period: financialPointLabel(point),
      reportDate: point.date || "",
      sourcePeriodType: point.sourcePeriodType || "",
      derivation: point.derivation || "",
      metrics
    };
  });
  const industryResearchPlan = buildIndustryResearchPlan(financials, extras.profile || {});
  return {
    analysisContractVersion: FINANCIAL_ANALYSIS_CONTRACT_VERSION,
    company: {
      market: financials.market,
      symbol: financials.symbol,
      name: financials.name,
      currency: financials.currency,
      displayUnit: financials.unitLabel,
      profile: {
        name: extras.profile?.name || "",
        chineseName: extras.profile?.chineseName || "",
        sector: extras.profile?.sector || "",
        industry: extras.profile?.industry || "",
        region: extras.profile?.region || "",
        marketCap: extras.profile?.marketCap || "",
        businessDescription: extras.profile?.businessDescription || "",
        profileSource: extras.profile?.profileSource || "",
        status: extras.profile?.status || ""
      }
    },
    generatedAt: new Date().toISOString(),
    source: financials.source,
    sourceUpdatedAt: financials.generatedAt,
    periodType: quarterlyPoints.length ? "quarterly" : "annual",
    latestPeriod: latestForecast?.period || financialPointLabel(points[points.length - 1]),
    performanceForecasts,
    accuracyNotes: financials.accuracyNotes || [],
    requiredRules: [
      "财务报表数值只能使用本 JSON 中的 raw/display、period 和 accuracyNotes；市场、行业、产品、竞争和政策等外部事实在输入不足时必须联网补证。",
      "performanceForecasts 是尚未被正式财报替代的结构化业绩预告，必须与已披露实际财务严格区分；七项验证的业绩项应优先引用最新归母、扣非、营收预告区间和同比区间，不得把预告中点写成已实现业绩。",
      "必须结合 evidencePackage.documents 中的 textSample、excerpts 和 riskExcerpts 分析财报/公告正文；riskExcerpts 是服务端从财报、招股书或投资者关系公告中抽取的潜在风险线索。",
      "隐藏风险必须重点核对：收入增长与经营现金流是否背离、应收账款和存货是否异常扩张、合同负债/预收是否支撑需求、毛利率是否承压、客户集中/关联交易/诉讼担保/减值/流动性风险是否出现。",
      "现金流分析必须同时核对经营现金流、资本开支、自由现金流和期末现金余额；自由现金流为 null 时必须说明资本开支或经营现金流缺失。",
      "商业质量分析优先基于 company.profile、evidencePackage、externalContext.companyOverride 和财务指标交叉验证；证据不足时必须先联网检索公司公告、IR、行业协会和权威数据源。",
      "必须先依据 industryResearchPlan 识别公司的主营产品/服务和赚钱方式。industryResearchPlan 是研究框架而非公司事实；若分类不准确，需基于正文证据纠正并降低分类置信度。",
      "必须结构化输出 businessProfile、keyCatalyst、marketCeilingAnalysis 和 supplyExpansion：分别回答主营产品与利润来源、未来2-3年最重要的新产品/新市场/新技术、核心产品对应的最窄赛道天花板、增长瓶颈从准备到有效供给的解除周期。",
      "供需分析必须区分名义投产与可销售/可盈利的有效供给；制造业拆审批/建设/设备/认证/爬坡，金融拆资本/额度/投放/风险观察，医疗拆临床/审批/准入/商业化，服务业拆牌照/人才/网点/成熟期。",
      "扩产或瓶颈解除周期必须优先引用公司公告、环评/审批、项目计划或行业原始证据；行业适配器中的周期描述只能用作待验证框架，不得冒充公司已确认时间。",
      "若结构化资料缺少市场份额、竞争对手、客户认证、专利、宏观或行业数据，必须先检查 externalContext.companyOverride、externalContext.webSupplement、externalContext.macroPolicy.documents 和 externalContext.industryView.documents；抓到网页/PDF正文时可作为外部证据，只有 webResults 搜索摘要时只能作为待验证线索。",
      "当前经济、货币政策和行业景气天花板优先基于 externalContext.macroPolicy、externalContext.industryView 以及其 documents/webResults；Codex 模式若关键数据仍缺失，必须按 gapReview 查询词自行联网补证，并记录来源、日期和 URL；不能用无来源模型记忆补全。",
      "如果 externalContext.macroPolicy、industryView 或 companyOverride 为 partial，必须说明证据等级并继续联网补证；多源检索后仍无公开披露时，写明已查方向与未披露边界。",
      "如果 evidencePackage.coverage 中某类资料为 missing、partial 或 failed，相关结论必须降级为证据不足，并在 dataQuality 或对应章节说明还缺什么。",
      "如果 context.gapSupplements 存在，说明服务端已经按 leaderValidation 每个验证点做过自动联网补证；leaderValidation.checks 的 missingEvidence 不得写成要求用户补充，而要写成：已自动补搜哪些方向、仍未找到何种可验证证据，或把已找到的正文证据移入 evidence。",
      "隐藏风险分析只基于财报数据、公告正文、riskExcerpts 和外部补证材料，不调用或输出 minesweeper；财报排雷由页面独立按钮触发。",
      "财务字段为 null 时必须先联网查公司财报/公告或监管原文；多源检索后仍无公开披露时标注‘公开来源未披露’，不能猜测数值。",
      "A股 flow 指标如标注 single-quarter，表示已经从累计值差分为单季值；stock 指标为期末余额。",
      "美股季度数据只包含 SEC companyfacts 明确季度 frame 的事实。"
    ],
    industryResearchPlan,
    externalContext: compactExternalContextForAnalysis(extras.externalContext || {}),
    leaderValidation: compactLeaderValidationForAnalysis(financials.leaderValidation || extras.leaderValidation || {}),
    gapReview: extras.gapReview || null,
    gapSupplements: (Array.isArray(extras.gapSupplements) ? extras.gapSupplements : [])
      .slice(0, 3)
      .map((section) => compactExternalContextSection(section)),
    evidencePackage: compactEvidencePackageForAnalysis(extras.evidencePackage || {}),
    metrics: LLM_ANALYSIS_METRIC_KEYS.map((key) => metricSnapshotForAnalysis(points, key, financials, metricMap)),
    periods: periodRows,
    annualReference: annual.slice(-6).map((point) => ({
      period: financialPointLabel(point),
      reportDate: point.date || "",
      revenue: valueObjectForAnalysis(point, "revenue", financials, metricMap),
      netIncome: valueObjectForAnalysis(point, "netIncome", financials, metricMap),
      operatingCashFlow: valueObjectForAnalysis(point, "operatingCashFlow", financials, metricMap),
      freeCashFlow: valueObjectForAnalysis(point, "freeCashFlow", financials, metricMap),
      cash: valueObjectForAnalysis(point, "cash", financials, metricMap),
      debtAssetRatio: valueObjectForAnalysis(point, "debtAssetRatio", financials, metricMap)
    }))
  };
}

function financialAnalysisResponseSchema() {
  const stringArray = { type: "array", items: { type: "string" } };
  const businessProduct = {
    type: "object",
    additionalProperties: false,
    required: ["name", "role", "revenueContribution", "monetization", "customers", "evidence"],
    properties: {
      name: { type: "string" },
      role: { type: "string" },
      revenueContribution: { type: "string" },
      monetization: { type: "string" },
      customers: { type: "string" },
      evidence: stringArray
    }
  };
  const businessProfile = {
    type: "object",
    additionalProperties: false,
    required: [
      "primaryIndustry",
      "subIndustry",
      "adapterKey",
      "classificationConfidence",
      "businessModels",
      "primaryProducts",
      "profitFormula",
      "profitDrivers",
      "evidence",
      "missingEvidence"
    ],
    properties: {
      primaryIndustry: { type: "string" },
      subIndustry: { type: "string" },
      adapterKey: { type: "string" },
      classificationConfidence: { type: "string" },
      businessModels: stringArray,
      primaryProducts: { type: "array", items: businessProduct },
      profitFormula: { type: "string" },
      profitDrivers: stringArray,
      evidence: stringArray,
      missingEvidence: stringArray
    }
  };
  const keyCatalyst = {
    type: "object",
    additionalProperties: false,
    required: ["name", "type", "stage", "whyMostImportant", "commercializationWindow", "revenuePath", "evidence", "missingEvidence", "risks"],
    properties: {
      name: { type: "string" },
      type: { type: "string" },
      stage: { type: "string" },
      whyMostImportant: { type: "string" },
      commercializationWindow: { type: "string" },
      revenuePath: { type: "string" },
      evidence: stringArray,
      missingEvidence: stringArray,
      risks: stringArray
    }
  };
  const marketCeilingAnalysis = {
    type: "object",
    additionalProperties: false,
    required: [
      "coreProduct",
      "marketDefinition",
      "companyMonetization",
      "tam",
      "sam",
      "currentPenetration",
      "companyShare",
      "ceilingFormula",
      "baseCase",
      "upsideCase",
      "downsideCase",
      "evidence",
      "missingEvidence",
      "risks"
    ],
    properties: {
      coreProduct: { type: "string" },
      marketDefinition: { type: "string" },
      companyMonetization: { type: "string" },
      tam: { type: "string" },
      sam: { type: "string" },
      currentPenetration: { type: "string" },
      companyShare: { type: "string" },
      ceilingFormula: { type: "string" },
      baseCase: { type: "string" },
      upsideCase: { type: "string" },
      downsideCase: { type: "string" },
      evidence: stringArray,
      missingEvidence: stringArray,
      risks: stringArray
    }
  };
  const supplyExpansion = {
    type: "object",
    additionalProperties: false,
    required: [
      "bottleneckProduct",
      "bottleneckType",
      "currentSupplyDemand",
      "expansionMode",
      "preparationAndApproval",
      "constructionOrDevelopment",
      "qualificationAndRamp",
      "companyConfirmedCycle",
      "industryReferenceCycle",
      "totalCycle",
      "cycleConfidence",
      "effectiveSupplyWindow",
      "shortageWindow",
      "evidence",
      "missingEvidence",
      "risks"
    ],
    properties: {
      bottleneckProduct: { type: "string" },
      bottleneckType: { type: "string" },
      currentSupplyDemand: { type: "string" },
      expansionMode: { type: "string" },
      preparationAndApproval: { type: "string" },
      constructionOrDevelopment: { type: "string" },
      qualificationAndRamp: { type: "string" },
      companyConfirmedCycle: { type: "string" },
      industryReferenceCycle: { type: "string" },
      totalCycle: { type: "string" },
      cycleConfidence: { type: "string" },
      effectiveSupplyWindow: { type: "string" },
      shortageWindow: { type: "string" },
      evidence: stringArray,
      missingEvidence: stringArray,
      risks: stringArray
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
    required: [
      "score",
      "level",
      "summary",
      "businessProfile",
      "keyCatalyst",
      "marketCeilingAnalysis",
      "supplyExpansion",
      "checks",
      "redFlags",
      "missingEvidence"
    ],
    properties: {
      score: { type: "number" },
      level: { type: "string" },
      summary: { type: "string" },
      businessProfile,
      keyCatalyst,
      marketCeilingAnalysis,
      supplyExpansion,
      checks: {
        type: "array",
        items: leaderValidationCheck
      },
      redFlags: stringArray,
      missingEvidence: stringArray
    }
  };
  const gapReview = {
    type: "object",
    additionalProperties: false,
    required: ["status", "summary", "filledGaps", "remainingGaps", "nextQueries"],
    properties: {
      status: { type: "string" },
      summary: { type: "string" },
      filledGaps: stringArray,
      remainingGaps: stringArray,
      nextQueries: stringArray
    }
  };
  return {
    type: "object",
    additionalProperties: false,
    required: [
      "summary",
      "overall",
      "growth",
      "profitability",
      "cashFlow",
      "balanceSheet",
      "productMoat",
      "pricingPower",
      "durability",
      "macroPolicy",
      "industryCeiling",
      "growthCertainty",
      "leaderValidation",
      "gapReview",
      "risks",
      "watchItems",
      "dataQuality",
      "disclaimer"
    ],
    properties: {
      summary: { type: "string" },
      overall: { type: "string" },
      growth: stringArray,
      profitability: stringArray,
      cashFlow: stringArray,
      balanceSheet: stringArray,
      productMoat: stringArray,
      pricingPower: stringArray,
      durability: stringArray,
      macroPolicy: stringArray,
      industryCeiling: stringArray,
      growthCertainty: stringArray,
      leaderValidation,
      gapReview,
      risks: stringArray,
      watchItems: stringArray,
      dataQuality: stringArray,
      disclaimer: { type: "string" }
    }
  };
}

module.exports = {
  LLM_ANALYSIS_METRIC_KEYS,
  FINANCIAL_ANALYSIS_CONTRACT_VERSION,
  compactAnalysisText,
  compactWebResultForAnalysis,
  compactEvidencePackageForAnalysis,
  compactExternalContextSection,
  compactExternalContextForAnalysis,
  compactLeaderValidationForAnalysis,
  compactMinesweeperPrecheckForAnalysis,
  stableAnalysisInputForHash,
  hasMeaningfulContext,
  buildFinancialAnalysisContext,
  financialAnalysisResponseSchema
};
