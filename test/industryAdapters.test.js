const test = require("node:test");
const assert = require("node:assert/strict");

const {
  INDUSTRY_ADAPTERS,
  buildIndustryResearchPlan
} = require("../src/features/analysis/industryAdapters");
const { financialAnalysisResponseSchema } = require("../src/features/analysis/context");
const { buildFinancialAnalysisGapPlan } = require("../src/features/financials/analysisGaps");
const {
  financialAnalysisExactCacheName,
  financialAnalysisLatestCacheName
} = require("../src/features/analysis/cache");

test("industry registry covers the intended public-company families", () => {
  assert.equal(INDUSTRY_ADAPTERS.length, 33);
  assert.equal(new Set(INDUSTRY_ADAPTERS.map((item) => item.key)).size, INDUSTRY_ADAPTERS.length);
  for (const item of INDUSTRY_ADAPTERS) {
    assert.ok(item.label);
    assert.ok(item.productFocus);
    assert.ok(item.ceilingMethod);
    assert.ok(item.bottleneckMethod);
    assert.ok(item.expansionCycle);
  }
});

test("classifier selects specialized adapters and business models", () => {
  const cases = [
    [{ name: "Micron" }, { sector: "Technology", industry: "Semiconductors", businessDescription: "DRAM NAND memory chip manufacturer" }, "semiconductor"],
    [{ name: "招商银行" }, { sector: "Financial Services", industry: "Banks", businessDescription: "商业银行与财富管理" }, "banking"],
    [{ name: "恒瑞医药" }, { sector: "Healthcare", industry: "创新药", businessDescription: "创新药临床研发与药品销售" }, "innovativePharma"],
    [{ name: "爱尔眼科" }, { sector: "Healthcare", industry: "医疗服务", businessDescription: "眼科医院和医疗服务" }, "healthcareServices"],
    [{ name: "比亚迪" }, { sector: "交运设备-汽车-乘用车", industry: "乘用车", businessDescription: "新能源汽车、动力电池与汽车电子" }, "automotive"]
  ];
  for (const [financials, profile, expected] of cases) {
    const plan = buildIndustryResearchPlan(financials, profile);
    assert.equal(plan.classification.adapterKey, expected);
    assert.ok(plan.businessModels.length);
    assert.ok(plan.researchInstructions.length >= 5);
  }
});

test("unknown industries keep an explicit low-confidence fallback", () => {
  const plan = buildIndustryResearchPlan({ name: "示例公司" }, { industry: "未分类行业", businessDescription: "特殊服务" });
  assert.equal(plan.classification.adapterKey, "general");
  assert.equal(plan.classification.confidence, "low");
  assert.equal(plan.classification.fallback, true);
});

test("financial analysis schema requires the four structured research outputs", () => {
  const schema = financialAnalysisResponseSchema();
  const validation = schema.properties.leaderValidation;
  for (const key of ["businessProfile", "keyCatalyst", "marketCeilingAnalysis", "supplyExpansion"]) {
    assert.ok(validation.required.includes(key));
    assert.ok(validation.properties[key]);
  }
  assert.ok(validation.properties.supplyExpansion.required.includes("totalCycle"));
  assert.ok(validation.properties.supplyExpansion.required.includes("companyConfirmedCycle"));
  assert.ok(validation.properties.supplyExpansion.required.includes("industryReferenceCycle"));
  assert.ok(validation.properties.marketCeilingAnalysis.required.includes("companyMonetization"));
  assert.equal(schema.required.includes("minesweeper"), false);
  assert.equal(Object.hasOwn(schema.properties, "minesweeper"), false);
});

test("large-model analysis and seven-item validation use isolated caches", () => {
  const analysisExact = financialAnalysisExactCacheName("codex", "cn", "688519", "same-input", "analysis");
  const validationExact = financialAnalysisExactCacheName("codex", "cn", "688519", "same-input", "validation");
  assert.notEqual(analysisExact, validationExact);
  assert.match(analysisExact, /-analysis-/);
  assert.match(validationExact, /-validation-/);
  assert.notEqual(
    financialAnalysisLatestCacheName("cn", "688519", "analysis"),
    financialAnalysisLatestCacheName("cn", "688519", "validation")
  );
});

test("gap planner prioritizes business, product, ceiling and capacity-cycle queries", () => {
  const plan = buildFinancialAnalysisGapPlan({
    financials: { market: "cn", symbol: "600000", name: "示例银行" },
    profile: { sector: "金融", industry: "银行", businessDescription: "商业银行" },
    analysis: {
      leaderValidation: {
        missingEvidence: ["缺少主营产品、重点新产品、市场天花板和瓶颈解除周期。"],
        checks: [
          { key: "newProductMarket", label: "新产品/新市场", status: "缺证据", score: 40, summary: "待补", missingEvidence: ["缺少重点新产品"], risks: [] },
          { key: "marketCeiling", label: "赛道天花板", status: "缺证据", score: 40, summary: "待补", missingEvidence: ["缺少市场空间"], risks: [] },
          { key: "supplyDemandBottleneck", label: "供需瓶颈", status: "缺证据", score: 40, summary: "待补", missingEvidence: ["缺少瓶颈周期"], risks: [] }
        ]
      },
      gapReview: { remainingGaps: ["主营产品和赚钱方式不明"] }
    },
    queryLimit: 14
  });
  assert.equal(plan.shouldSearch, true);
  assert.equal(plan.industryClassification.adapterKey, "banking");
  assert.match(plan.queries[0], /主营产品.*收入构成.*赚钱/);
  assert.ok(plan.queries.some((query) => /扩产|周期|有效产能/.test(query)));
});
