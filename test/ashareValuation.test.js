const test = require("node:test");
const assert = require("node:assert/strict");

const {
  valuationTemplateKey,
  buildValuationBenchmarks,
  calculateAshareValuation,
  applyAshareValuations,
  refreshAshareCompositeScore
} = require("../src/features/ashare/valuation");
const { isBrightRankingRow } = require("../src/features/ranking/candidates");

function quote(symbol, industry, value) {
  return {
    symbol,
    industry,
    tradeDate: "2026-07-14",
    peTtm: value,
    pbMrq: value / 10,
    psTtm: value / 5
  };
}

function peers(industry, count = 12) {
  return Array.from({ length: count }, (_, index) => quote(String(index + 1).padStart(6, "0"), industry, 10 + index * 5));
}

function rankingRow(score = 70, overrides = {}) {
  return {
    symbol: "000001",
    score,
    metrics: {
      revenue: { growthPct: 0.3 },
      netIncome: { growthPct: 0.4, current: { value: 100 } },
      roe: 0.16
    },
    ...overrides
  };
}

test("maps A-share subindustries to distinct valuation templates", () => {
  assert.equal(valuationTemplateKey("银行Ⅱ"), "bank");
  assert.equal(valuationTemplateKey("工业金属"), "cyclical");
  assert.equal(valuationTemplateKey("数字芯片设计"), "semiconductorDesign");
  assert.equal(valuationTemplateKey("半导体设备"), "semiconductorEquipment");
  assert.equal(valuationTemplateKey("半导体"), "broadSemiconductor");
  assert.equal(valuationTemplateKey("其他电子Ⅱ", "电子元器件分销业务"), "distributor");
  assert.equal(valuationTemplateKey("半导体", "集成电路封装测试服务"), "semiconductorPackaging");
  assert.equal(valuationTemplateKey("半导体", "", "300475"), "distributor");
  assert.equal(valuationTemplateKey("化学制药", "", "688266"), "special");
  assert.equal(valuationTemplateKey("化学制药"), "maturePharma");
  assert.equal(valuationTemplateKey("种植业"), "cyclical");
  assert.equal(valuationTemplateKey("环境治理"), "environmentalProjects");
  assert.equal(valuationTemplateKey("电网设备"), "industrialEquipment");
  assert.equal(valuationTemplateKey("医疗服务"), "broadHealthcareServices");
  assert.equal(valuationTemplateKey("医疗服务", "非临床评价服务"), "croServices");
  assert.equal(valuationTemplateKey("医疗服务", "原料药CDMO研发生产服务"), "cdmoServices");
  assert.equal(valuationTemplateKey("医疗服务", "", "603127"), "croServices");
  assert.equal(valuationTemplateKey("医疗服务", "", "688796"), "biotechPlatform");
  assert.equal(valuationTemplateKey("食品饮料"), "consumer");
  assert.equal(valuationTemplateKey("房地产开发"), "special");
});

test("current peer percentiles reward cheap growth stocks and penalize expensive ones", () => {
  const universe = peers("半导体设备");
  const benchmarks = buildValuationBenchmarks(universe);
  const cheap = calculateAshareValuation(rankingRow(), universe[0], benchmarks);
  const expensive = calculateAshareValuation(rankingRow(), universe[universe.length - 1], benchmarks);
  assert.ok(cheap.adjustment > 0);
  assert.ok(expensive.adjustment < 0);
  assert.ok(cheap.totalScore > expensive.totalScore);
  assert.equal(cheap.rawScore, cheap.baseScore + cheap.adjustment);
  assert.equal(cheap.templateLabel, "半导体设备 PE-PS");
});

test("valuation does not reward growth a second time when multiples are unchanged", () => {
  const universe = peers("消费电子");
  const benchmarks = buildValuationBenchmarks(universe);
  const slow = calculateAshareValuation(
    rankingRow(70, { metrics: { revenue: { growthPct: 0.01 }, netIncome: { growthPct: 0.01 } } }),
    universe[5],
    benchmarks
  );
  const fast = calculateAshareValuation(
    rankingRow(70, { metrics: { revenue: { growthPct: 5 }, netIncome: { growthPct: 20 } } }),
    universe[5],
    benchmarks
  );
  assert.equal(fast.adjustment, slow.adjustment);
});

test("audited distributors exclude PS and cap positive valuation credit", () => {
  const universe = peers("其他电子Ⅱ");
  universe[0] = { ...universe[0], symbol: "300475", peTtm: 5, pbMrq: 0.5, psTtm: 0.01 };
  const valuation = calculateAshareValuation(
    rankingRow(68, { symbol: "300475" }),
    universe[0],
    buildValuationBenchmarks(universe)
  );
  assert.equal(valuation.templateKey, "distributor");
  assert.equal(valuation.classificationSource, "audited-business");
  assert.equal(valuation.metrics.psTtm, undefined);
  assert.ok(valuation.adjustment <= 3);
});

test("audited CROs reduce PS weight while biotech platforms require SOTP", () => {
  const universe = peers("医疗服务");
  universe[0] = { ...universe[0], symbol: "603127", peTtm: 30, pbMrq: 4, psTtm: 40 };
  universe[1] = { ...universe[1], symbol: "688796", peTtm: 200, pbMrq: 20, psTtm: 40 };
  const benchmarks = buildValuationBenchmarks(universe);
  const cro = calculateAshareValuation(
    rankingRow(68, { symbol: "603127" }),
    universe[0],
    benchmarks
  );
  const platform = calculateAshareValuation(
    rankingRow(85, { symbol: "688796" }),
    universe[1],
    benchmarks
  );
  const cdmoQuote = { ...universe[2], symbol: "301201", peTtm: -100, psTtm: 30 };
  const cdmo = calculateAshareValuation(
    rankingRow(80, { symbol: "301201" }),
    cdmoQuote,
    benchmarks
  );
  assert.equal(cro.templateKey, "croServices");
  assert.equal(cro.templateLabel, "CRO PE-PS代理");
  assert.equal(cro.classificationSource, "audited-business");
  assert.equal(cro.metrics.pbMrq, undefined);
  assert.equal(platform.templateKey, "biotechPlatform");
  assert.equal(platform.status, "unavailable");
  assert.equal(platform.adjustment, 0);
  assert.equal(cdmo.templateKey, "cdmoServices");
  assert.equal(cdmo.status, "missing");
  assert.equal(cdmo.adjustment, 0);
  assert.match(cdmo.reason, /主指标缺失/);
});

test("cyclical templates cap positive adjustment to avoid peak-earnings value traps", () => {
  const universe = peers("工业金属");
  const valuation = calculateAshareValuation(rankingRow(), universe[0], buildValuationBenchmarks(universe));
  assert.equal(valuation.templateKey, "cyclical");
  assert.ok(valuation.adjustment <= 6);
});

test("special-asset templates do not force a score without NAV or rNPV data", () => {
  const universe = peers("房地产开发");
  const valuation = calculateAshareValuation(rankingRow(), universe[0], buildValuationBenchmarks(universe));
  assert.equal(valuation.status, "unavailable");
  assert.equal(valuation.adjustment, 0);
  assert.equal(valuation.totalScore, 70);
});

test("valuation changes composite rank but not the fundamental quality gate", () => {
  const universe = peers("半导体设备");
  const row = rankingRow(25, { symbol: universe[0].symbol });
  applyAshareValuations([row], universe);
  assert.equal(row.baseScore, 25);
  assert.ok(row.score > row.baseScore);
  assert.equal(isBrightRankingRow(row), false);

  row.baseScore = 40;
  refreshAshareCompositeScore(row);
  assert.equal(isBrightRankingRow(row), true);
  assert.equal(row.score, 40 + row.valuation.adjustment);
  assert.equal(row.valuation.rawScore, row.baseScore + row.valuation.adjustment);
});
