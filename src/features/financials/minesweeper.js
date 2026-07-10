const { finiteOrNull } = require("../../core/number");
const { sortFinancialPoints, financialPointLabel } = require("./points");

const LAYER_SCORE = {
  0: { warn: 0, fail: 1000 },
  1: { warn: 6, fail: 12 },
  2: { warn: 7, fail: 14 },
  3: { warn: 6, fail: 12 },
  4: { warn: 8, fail: 16 },
  5: { warn: 5, fail: 10 },
  6: { warn: 4, fail: 8 }
};

const RULES = [
  ["0.1", "Layer 0", "审计意见异常"],
  ["0.2", "Layer 0", "披露时点异常或延期"],
  ["1.1", "Layer 1", "毛利率异常波动"],
  ["1.2", "Layer 1", "毛利率上升但应收上升、应付下降"],
  ["1.3", "Layer 1", "运输/履约费用与收入不匹配"],
  ["1.4", "Layer 1", "其他业务收入异常"],
  ["1.5", "Layer 1", "费用率异常下降"],
  ["1.6", "Layer 1", "减值准备不足或突增"],
  ["2.1", "Layer 2", "经营现金流与投资现金流背离"],
  ["2.2", "Layer 2", "经营现金流持续为负"],
  ["2.3", "Layer 2", "高现金与高有息负债并存"],
  ["3.1", "Layer 3", "应收增长快于收入增长"],
  ["3.2", "Layer 3", "存货周转压力与毛利率改善并存"],
  ["3.3", "Layer 3", "在建工程长期不转固"],
  ["3.4", "Layer 3", "长期待摊费用异常"],
  ["3.5", "Layer 3", "坏账计提低于同业"],
  ["4.1", "Layer 4", "经营现金流/净利润低于 1"],
  ["4.2", "Layer 4", "销售收现/收入低于 1"],
  ["4.3", "Layer 4", "利润扩张但资产过快扩张"],
  ["4.4", "Layer 4", "经营利润与净利润明显背离"],
  ["4.5", "Layer 4", "净利润增长但自由现金流为负"],
  ["5.1", "Layer 5", "审计机构更换"],
  ["5.2", "Layer 5", "大股东减持或质押风险"],
  ["5.3", "Layer 5", "财务负责人/高管频繁变动"],
  ["5.4", "Layer 5", "独立董事异常离任"],
  ["5.5", "Layer 5", "客户/供应商真实性异常"],
  ["5.6", "Layer 5", "跨行业并购或商誉风险"],
  ["5.7", "Layer 5", "其他应收款或关联方资金占用"],
  ["5.8", "Layer 5", "监管问询、处罚或诉讼担保"],
  ["6.1", "Layer 6", "农业/生物资产等高造假风险行业"],
  ["6.2", "Layer 6", "研发资本化异常"]
];

function finiteNumber(value) {
  return finiteOrNull(value);
}

function pct(value) {
  const number = finiteNumber(value);
  if (number == null) return "--";
  return `${number >= 0 ? "+" : ""}${(number * 100).toFixed(Math.abs(number) >= 1 ? 0 : 1)}%`;
}

function pp(value) {
  const number = finiteNumber(value);
  if (number == null) return "--";
  return `${number >= 0 ? "+" : ""}${(number * 100).toFixed(1)}pct`;
}

function money(value, payload) {
  const number = finiteNumber(value);
  if (number == null) return "--";
  const divisor = payload?.unitDivisor || 1;
  const unit = payload?.unitLabel || "";
  const scaled = number / divisor;
  return `${scaled.toLocaleString("zh-CN", {
    maximumFractionDigits: Math.abs(scaled) >= 100 ? 0 : 2
  })}${unit}`;
}

function ratioChange(current, previous) {
  const currentValue = finiteNumber(current);
  const previousValue = finiteNumber(previous);
  if (currentValue == null || previousValue == null || Math.abs(previousValue) < 1) return null;
  return (currentValue - previousValue) / Math.abs(previousValue);
}

function safeRatio(numerator, denominator) {
  const top = finiteNumber(numerator);
  const bottom = finiteNumber(denominator);
  if (top == null || bottom == null || Math.abs(bottom) < 1) return null;
  return top / Math.abs(bottom);
}

function grossMargin(point) {
  const grossProfit = finiteNumber(point?.grossProfit);
  const revenue = finiteNumber(point?.revenue);
  if (grossProfit == null || revenue == null || Math.abs(revenue) < 1) return null;
  return grossProfit / Math.abs(revenue);
}

function pointLabel(point) {
  return financialPointLabel(point || {});
}

function priorComparable(points, latest) {
  if (!latest) return null;
  if (latest.quarter) {
    return points.find((point) => point.year === latest.year - 1 && point.quarter === latest.quarter) || null;
  }
  return points.find((point) => point.year === latest.year - 1 && !point.quarter) || points[points.length - 2] || null;
}

function recentPoints(payload = {}) {
  const quarterly = sortFinancialPoints(payload.quarterly || []);
  const annual = sortFinancialPoints(payload.annual || []);
  return quarterly.length ? quarterly : annual;
}

function analysisPoints(payload = {}) {
  const annual = sortFinancialPoints(payload.annual || []);
  if (annual.length >= 3) return annual;
  return recentPoints(payload);
}

function layerNumber(layer) {
  const match = String(layer || "").match(/\d+/);
  return match ? Number(match[0]) : 0;
}

function rule(id, layer, name, verdict, detail, evidence = [], missingEvidence = []) {
  return {
    id,
    layer,
    name,
    verdict,
    detail,
    evidence: evidence.filter(Boolean).slice(0, 6),
    missingEvidence: missingEvidence.filter(Boolean).slice(0, 6)
  };
}

function skip(id, layer, name, detail, missingEvidence = []) {
  return rule(id, layer, name, "SKIP", detail, [], missingEvidence);
}

function countConsecutive(items, predicate) {
  let current = 0;
  let max = 0;
  for (const item of items) {
    if (predicate(item)) {
      current += 1;
      max = Math.max(max, current);
    } else {
      current = 0;
    }
  }
  return max;
}

function ruleById(rules, id) {
  return rules.find((item) => item.id === id);
}

function verdictScore(item) {
  const scores = LAYER_SCORE[layerNumber(item.layer)] || { warn: 4, fail: 8 };
  if (item.verdict === "FAIL") return scores.fail;
  if (item.verdict === "WARN") return scores.warn;
  return 0;
}

function riskLevel(score, hasGateFail) {
  if (hasGateFail) return "直接排除";
  if (score >= 46) return "极高风险";
  if (score >= 26) return "高风险";
  if (score >= 11) return "中等风险";
  return "低风险";
}

function baseSkipRules() {
  return new Map(
    RULES.map(([id, layer, name]) => [
      id,
      skip(id, layer, name, "当前结构化数据不足以核验该排雷项。", ["需要公告正文、审计报告、附注、问询函、客户供应商或同业数据补证。"])
    ])
  );
}

function buildFinancialMinesweeperPrecheck(payload = {}) {
  const rules = baseSkipRules();
  const points = recentPoints(payload);
  const annualOrSource = analysisPoints(payload);
  const latest = points[points.length - 1] || null;
  const previous = points[points.length - 2] || null;
  const priorYear = priorComparable(points, latest);

  rules.set("0.1", skip("0.1", "Layer 0", "审计意见异常", "当前结构化财务数据没有审计意见字段；年报或审计报告正文可补证。", [
    "需要审计意见、保留意见、强调事项、持续经营重大不确定性等原文。"
  ]));
  rules.set("0.2", skip("0.2", "Layer 0", "披露时点异常或延期", "当前结构化财务数据没有披露延期、修正或更正公告链路。", [
    "需要披露日期、延期公告、更正公告和交易所问询函。"
  ]));

  if (!latest) {
    return {
      version: 1,
      framework: "财报排雷 / Financial Report Minesweeper",
      source: "结构化财务数据预检 + /minesweeper 方法论",
      methodology: "没有可用报告期，无法执行结构化排雷。",
      latestPeriod: "",
      riskScore: 0,
      riskLevel: "缺少财务数据",
      summary: "没有可用报告期，无法进行财报排雷预检。",
      ruleCounts: { pass: 0, warn: 0, fail: 0, skip: RULES.length },
      keyFindings: [],
      positiveSignals: [],
      manualChecks: ["需要先获取历史财务报表。"],
      rules: Array.from(rules.values())
    };
  }

  const latestGm = grossMargin(latest);
  const priorGm = grossMargin(priorYear || previous);
  if (latestGm != null && priorGm != null) {
    const delta = latestGm - priorGm;
    const verdict = Math.abs(delta) >= 0.1 ? "FAIL" : Math.abs(delta) >= 0.05 ? "WARN" : "PASS";
    rules.set(
      "1.1",
      rule(
        "1.1",
        "Layer 1",
        "毛利率异常波动",
        verdict,
        `${pointLabel(latest)} 毛利率 ${pct(latestGm)}，可比期 ${pct(priorGm)}，变化 ${pp(delta)}。`,
        [`${pointLabel(latest)} 毛利 ${money(latest.grossProfit, payload)}，营收 ${money(latest.revenue, payload)}。`],
        verdict === "PASS" ? [] : ["需要产品结构、价格、成本、存货跌价和同业毛利率验证毛利率变化来源。"]
      )
    );
  } else {
    rules.set("1.1", skip("1.1", "Layer 1", "毛利率异常波动", "缺少毛利或可比期收入，无法判断毛利率异常。", [
      "需要毛利、营业收入和可比期数据。"
    ]));
  }

  const gmDelta = latestGm != null && priorGm != null ? latestGm - priorGm : null;
  const arGrowth = ratioChange(latest.accountsReceivable, priorYear?.accountsReceivable);
  const apGrowth = ratioChange(latest.accountsPayable, priorYear?.accountsPayable);
  if (gmDelta != null && arGrowth != null && apGrowth != null) {
    const suspicious = gmDelta > 0.02 && arGrowth > 0.2 && apGrowth < -0.05;
    const severe = gmDelta > 0.05 && arGrowth > 0.4 && apGrowth < -0.1;
    rules.set(
      "1.2",
      rule(
        "1.2",
        "Layer 1",
        "毛利率上升但应收上升、应付下降",
        severe ? "FAIL" : suspicious ? "WARN" : "PASS",
        `毛利率变化 ${pp(gmDelta)}，应收同比 ${pct(arGrowth)}，应付同比 ${pct(apGrowth)}。`,
        [`${pointLabel(latest)} 应收 ${money(latest.accountsReceivable, payload)}，应付 ${money(latest.accountsPayable, payload)}。`],
        suspicious ? ["需要排查信用放宽、提前确认收入、供应商付款节奏和坏账计提。"] : []
      )
    );
  } else {
    rules.set("1.2", skip("1.2", "Layer 1", "毛利率上升但应收上升、应付下降", "缺少应付账款或可比应收/毛利率数据，无法完整核验。", [
      "需要应收账款、应付账款、毛利率及其可比期数据。"
    ]));
  }

  rules.set("1.3", skip("1.3", "Layer 1", "运输/履约费用与收入不匹配", "当前结构化数据没有运输费、履约成本或销售费用明细。", [
    "需要销售费用附注、运输/仓储/履约成本及收入增速对比。"
  ]));
  rules.set("1.4", skip("1.4", "Layer 1", "其他业务收入异常", "当前结构化数据没有其他业务收入和成本明细。", [
    "需要其他业务收入、其他业务成本和附注说明。"
  ]));
  rules.set("1.5", skip("1.5", "Layer 1", "费用率异常下降", "当前结构化数据没有销售、管理、研发、财务费用细项。", [
    "需要期间费用明细和费用率可比数据。"
  ]));
  rules.set("1.6", skip("1.6", "Layer 1", "减值准备不足或突增", "当前结构化数据没有资产减值、信用减值和存货跌价明细。", [
    "需要减值损失、坏账准备、存货跌价准备和同业计提水平。"
  ]));

  const investingSamples = annualOrSource.filter((point) => finiteNumber(point.operatingCashFlow) != null && finiteNumber(point.investingCashFlow) != null).slice(-6);
  if (investingSamples.length) {
    const diverged = investingSamples.filter((point) => {
      const cfo = finiteNumber(point.operatingCashFlow);
      const investing = finiteNumber(point.investingCashFlow);
      return cfo > 0 && investing < 0 && Math.abs(investing) > Math.abs(cfo) * 0.8;
    });
    rules.set(
      "2.1",
      rule(
        "2.1",
        "Layer 2",
        "经营现金流与投资现金流背离",
        diverged.length >= 4 ? "FAIL" : diverged.length >= 2 ? "WARN" : "PASS",
        `最近 ${investingSamples.length} 个可用报告期中，${diverged.length} 期出现经营现金流为正但投资现金流大额流出的情况。`,
        diverged.slice(-3).map((point) => `${pointLabel(point)} 经营现金流 ${money(point.operatingCashFlow, payload)}，投资现金流 ${money(point.investingCashFlow, payload)}。`),
        diverged.length ? ["需要确认投资流出是否对应真实扩产、并购、理财或资金占用。"] : []
      )
    );
  } else {
    rules.set("2.1", skip("2.1", "Layer 2", "经营现金流与投资现金流背离", "缺少投资现金流字段，无法判断经营与投资现金流背离。", [
      "需要投资活动现金流净额和购建长期资产现金流。"
    ]));
  }

  const cashFlowSamples = annualOrSource.filter((point) => finiteNumber(point.operatingCashFlow) != null).slice(-6);
  if (cashFlowSamples.length) {
    const negativeCount = cashFlowSamples.filter((point) => finiteNumber(point.operatingCashFlow) < 0).length;
    const maxNegativeRun = countConsecutive(cashFlowSamples, (point) => finiteNumber(point.operatingCashFlow) < 0);
    rules.set(
      "2.2",
      rule(
        "2.2",
        "Layer 2",
        "经营现金流持续为负",
        maxNegativeRun >= 3 ? "FAIL" : maxNegativeRun >= 2 ? "WARN" : "PASS",
        `最近 ${cashFlowSamples.length} 个可用报告期中，经营现金流为负 ${negativeCount} 期，最长连续 ${maxNegativeRun} 期。`,
        cashFlowSamples.slice(-3).map((point) => `${pointLabel(point)} 经营现金流 ${money(point.operatingCashFlow, payload)}。`),
        maxNegativeRun >= 2 ? ["需要排查收入确认、回款质量、存货采购和上下游账期。"] : []
      )
    );
  } else {
    rules.set("2.2", skip("2.2", "Layer 2", "经营现金流持续为负", "缺少经营现金流数据。", ["需要经营活动现金流净额。"]));
  }

  rules.set("2.3", skip("2.3", "Layer 2", "高现金与高有息负债并存", "当前结构化数据有现金/总负债，但没有短债、长债、利息费用等有息负债明细，不能用总负债替代。", [
    "需要短期借款、一年内到期非流动负债、长期借款、应付债券和利息费用。"
  ]));

  const revenueGrowth = ratioChange(latest.revenue, priorYear?.revenue);
  if (arGrowth != null && revenueGrowth != null) {
    const suspicious = arGrowth > Math.max(0.2, revenueGrowth + 0.2);
    const severe = arGrowth > Math.max(0.4, revenueGrowth * 2);
    rules.set(
      "3.1",
      rule(
        "3.1",
        "Layer 3",
        "应收增长快于收入增长",
        severe ? "FAIL" : suspicious ? "WARN" : "PASS",
        `应收同比 ${pct(arGrowth)}，营收同比 ${pct(revenueGrowth)}。`,
        [`${pointLabel(latest)} 应收 ${money(latest.accountsReceivable, payload)}，营收 ${money(latest.revenue, payload)}。`],
        suspicious ? ["需要核对客户账期、坏账准备、收入确认政策和前五大客户回款。"] : []
      )
    );
  } else {
    rules.set("3.1", skip("3.1", "Layer 3", "应收增长快于收入增长", "缺少应收或可比营收数据。", [
      "需要应收账款和营业收入的可比期数据。"
    ]));
  }

  const latestInventoryRatio = safeRatio(latest.inventory, latest.revenue);
  const priorInventoryRatio = safeRatio(priorYear?.inventory, priorYear?.revenue);
  const inventoryRatioGrowth = ratioChange(latestInventoryRatio, priorInventoryRatio);
  if (inventoryRatioGrowth != null && gmDelta != null) {
    const suspicious = inventoryRatioGrowth > 0.1 && gmDelta > 0.01;
    const severe = inventoryRatioGrowth > 0.25 && gmDelta > 0.03;
    rules.set(
      "3.2",
      rule(
        "3.2",
        "Layer 3",
        "存货周转压力与毛利率改善并存",
        severe ? "FAIL" : suspicious ? "WARN" : "PASS",
        `用存货/收入近似观察周转压力：该比值同比 ${pct(inventoryRatioGrowth)}，毛利率变化 ${pp(gmDelta)}。`,
        [`${pointLabel(latest)} 存货 ${money(latest.inventory, payload)}。`],
        suspicious ? ["这是结构化代理指标，仍需存货周转天数、跌价准备、产品价格和库龄补证。"] : []
      )
    );
  } else {
    rules.set("3.2", skip("3.2", "Layer 3", "存货周转压力与毛利率改善并存", "缺少存货、收入或毛利率可比数据。", [
      "需要存货、营业收入、毛利率、存货跌价准备和库龄结构。"
    ]));
  }

  rules.set("3.3", skip("3.3", "Layer 3", "在建工程长期不转固", "当前结构化数据没有在建工程和转固明细。", [
    "需要在建工程余额、转固金额、项目进度和资本开支明细。"
  ]));
  rules.set("3.4", skip("3.4", "Layer 3", "长期待摊费用异常", "当前结构化数据没有长期待摊费用明细。", [
    "需要长期待摊费用余额、摊销政策和费用性质。"
  ]));
  rules.set("3.5", skip("3.5", "Layer 3", "坏账计提低于同业", "当前结构化数据没有坏账准备和同业计提数据。", [
    "需要坏账准备、账龄结构、前五大客户回款和同业坏账率。"
  ]));

  const cfoIncomeSamples = annualOrSource.filter((point) => finiteNumber(point.operatingCashFlow) != null && finiteNumber(point.netIncome) > 0).slice(-6);
  if (cfoIncomeSamples.length) {
    const belowOne = cfoIncomeSamples.filter((point) => safeRatio(point.operatingCashFlow, point.netIncome) < 1);
    const maxBelowOne = countConsecutive(cfoIncomeSamples, (point) => safeRatio(point.operatingCashFlow, point.netIncome) < 1);
    const latestRatio = safeRatio(latest.operatingCashFlow, latest.netIncome);
    rules.set(
      "4.1",
      rule(
        "4.1",
        "Layer 4",
        "经营现金流/净利润低于 1",
        maxBelowOne >= 3 || (latestRatio != null && latestRatio < 0) ? "FAIL" : belowOne.length >= 2 ? "WARN" : "PASS",
        `最近 ${cfoIncomeSamples.length} 个净利润为正的报告期中，经营现金流/净利润低于 1 的有 ${belowOne.length} 期，最长连续 ${maxBelowOne} 期。`,
        cfoIncomeSamples.slice(-3).map((point) => `${pointLabel(point)} CFO/净利润 ${pct(safeRatio(point.operatingCashFlow, point.netIncome))}。`),
        belowOne.length ? ["需要核对应收、存货、预收/合同负债、回款政策和利润现金含量。"] : []
      )
    );
  } else {
    rules.set("4.1", skip("4.1", "Layer 4", "经营现金流/净利润低于 1", "缺少净利润为正且有经营现金流的可比报告期。", [
      "需要净利润和经营活动现金流净额。"
    ]));
  }

  rules.set("4.2", skip("4.2", "Layer 4", "销售收现/收入低于 1", "当前结构化数据没有销售商品、提供劳务收到的现金字段。", [
    "需要销售收现、营业收入和应收账款周转数据。"
  ]));

  const assetGrowth = ratioChange(latest.totalAssets, priorYear?.totalAssets);
  const netIncomeGrowth = ratioChange(latest.netIncome, priorYear?.netIncome);
  if (assetGrowth != null && revenueGrowth != null && netIncomeGrowth != null) {
    const suspicious = netIncomeGrowth > 0.2 && assetGrowth > Math.max(0.3, revenueGrowth + 0.3);
    const severe = netIncomeGrowth > 0.2 && assetGrowth > Math.max(0.6, revenueGrowth + 0.6);
    rules.set(
      "4.3",
      rule(
        "4.3",
        "Layer 4",
        "利润扩张但资产过快扩张",
        severe ? "FAIL" : suspicious ? "WARN" : "PASS",
        `总资产同比 ${pct(assetGrowth)}，营收同比 ${pct(revenueGrowth)}，净利润同比 ${pct(netIncomeGrowth)}。`,
        [`${pointLabel(latest)} 总资产 ${money(latest.totalAssets, payload)}。`],
        suspicious ? ["需要确认资产扩张是否来自产能、并购、存货应收堆积或资金占用。"] : []
      )
    );
  } else {
    rules.set("4.3", skip("4.3", "Layer 4", "利润扩张但资产过快扩张", "缺少总资产、营收或净利润可比数据。", [
      "需要总资产、营收、净利润的可比期数据。"
    ]));
  }

  const operatingProfitRatio = safeRatio(latest.operatingProfit, latest.netIncome);
  if (operatingProfitRatio != null) {
    const divergence = Math.abs(operatingProfitRatio - 1);
    rules.set(
      "4.4",
      rule(
        "4.4",
        "Layer 4",
        "经营利润与净利润明显背离",
        divergence > 0.4 ? "FAIL" : divergence > 0.2 ? "WARN" : "PASS",
        `${pointLabel(latest)} 经营利润/净利润为 ${pct(operatingProfitRatio)}。`,
        [`经营利润 ${money(latest.operatingProfit, payload)}，净利润 ${money(latest.netIncome, payload)}。`],
        divergence > 0.2 ? ["需要排查投资收益、公允价值变动、政府补助、减值、汇兑和所得税影响。"] : []
      )
    );
  } else {
    rules.set("4.4", skip("4.4", "Layer 4", "经营利润与净利润明显背离", "缺少经营利润或净利润数据。", [
      "需要经营利润、净利润和非经常性损益明细。"
    ]));
  }

  const fcfSamples = points
    .map((point) => {
      const comparable = priorComparable(points, point);
      return {
        point,
        netIncomeGrowth: ratioChange(point.netIncome, comparable?.netIncome),
        fcf: finiteNumber(point.freeCashFlow)
      };
    })
    .filter((item) => item.netIncomeGrowth != null && item.fcf != null)
    .slice(-6);
  if (fcfSamples.length) {
    const negativeWhileGrowing = fcfSamples.filter((item) => item.netIncomeGrowth > 0.2 && item.fcf < 0);
    rules.set(
      "4.5",
      rule(
        "4.5",
        "Layer 4",
        "净利润增长但自由现金流为负",
        negativeWhileGrowing.length >= 2 ? "FAIL" : negativeWhileGrowing.length >= 1 ? "WARN" : "PASS",
        `最近 ${fcfSamples.length} 个可比报告期中，净利润增长但自由现金流为负 ${negativeWhileGrowing.length} 期。`,
        negativeWhileGrowing.slice(-3).map((item) => `${pointLabel(item.point)} 净利润同比 ${pct(item.netIncomeGrowth)}，自由现金流 ${money(item.fcf, payload)}。`),
        negativeWhileGrowing.length ? ["需要区分扩产阶段性投入与经营质量恶化，核对资本开支、回款和存货。"] : []
      )
    );
  } else {
    rules.set("4.5", skip("4.5", "Layer 4", "净利润增长但自由现金流为负", "缺少自由现金流或净利润可比数据。", [
      "需要经营现金流、资本开支和净利润可比期数据。"
    ]));
  }

  const industryText = [payload.industry, payload.sector, payload.profile?.industry, payload.profile?.sector].filter(Boolean).join(" ");
  if (industryText) {
    const agricultureRisk = /农业|种植|养殖|畜牧|水产|渔业|林业|生物资产/.test(industryText);
    rules.set(
      "6.1",
      rule(
        "6.1",
        "Layer 6",
        "农业/生物资产等高造假风险行业",
        agricultureRisk ? "WARN" : "PASS",
        agricultureRisk ? `行业描述命中高造假风险关键词：${industryText}。` : `行业描述未命中农业/生物资产高风险关键词：${industryText}。`,
        industryText ? [`行业/板块：${industryText}`] : [],
        agricultureRisk ? ["需要重点核验存货、生物资产、客户和现金流真实性。"] : []
      )
    );
  } else {
    rules.set("6.1", skip("6.1", "Layer 6", "农业/生物资产等高造假风险行业", "财务 payload 未携带行业字段，无法执行行业风险门槛。", [
      "需要公司行业、主营业务和资产类型。"
    ]));
  }
  rules.set("6.2", skip("6.2", "Layer 6", "研发资本化异常", "当前结构化数据没有研发费用资本化比例。", [
    "需要研发费用、开发支出、无形资产增加额和资本化政策。"
  ]));

  const finalRules = Array.from(rules.values());
  let score = finalRules.reduce((total, item) => total + verdictScore(item), 0);
  const r12 = ruleById(finalRules, "1.2");
  const r31 = ruleById(finalRules, "3.1");
  const r32 = ruleById(finalRules, "3.2");
  const r41 = ruleById(finalRules, "4.1");
  const r23 = ruleById(finalRules, "2.3");
  if (r12?.verdict === "FAIL" && r31?.verdict === "FAIL") score += 6;
  if (r32?.verdict === "FAIL") score += 10;
  if (r23?.verdict === "FAIL" && r41?.verdict === "FAIL") score += 8;
  const gateFail = finalRules.some((item) => item.layer === "Layer 0" && item.verdict === "FAIL");
  const boundedScore = gateFail ? 100 : Math.min(100, Math.max(0, Math.round(score)));
  const counts = finalRules.reduce(
    (acc, item) => {
      acc[String(item.verdict || "skip").toLowerCase()] += 1;
      return acc;
    },
    { pass: 0, warn: 0, fail: 0, skip: 0 }
  );
  const problemRules = finalRules.filter((item) => item.verdict === "WARN" || item.verdict === "FAIL");
  const passRules = finalRules.filter((item) => item.verdict === "PASS");
  const skippedRules = finalRules.filter((item) => item.verdict === "SKIP");
  const level = riskLevel(boundedScore, gateFail);

  return {
    version: 1,
    framework: "财报排雷 / Financial Report Minesweeper",
    source: "结构化财务数据预检 + /minesweeper 方法论",
    methodology: "根据 /minesweeper 的 7 层排雷框架，对当前已获取的结构化财务数据先做可计算预检；不可由结构化字段验证的项目保留为 SKIP/待核验，不做猜测。",
    latestPeriod: pointLabel(latest),
    riskScore: boundedScore,
    riskLevel: level,
    summary: `${pointLabel(latest)} 结构化排雷预检为${level}，风险分 ${boundedScore}；FAIL ${counts.fail} 项，WARN ${counts.warn} 项，SKIP ${counts.skip} 项。`,
    ruleCounts: counts,
    keyFindings: problemRules.map((item) => `${item.name}: ${item.detail}`).slice(0, 10),
    positiveSignals: passRules.map((item) => `${item.name}: ${item.detail}`).slice(0, 8),
    manualChecks: skippedRules.map((item) => `${item.name}: ${item.missingEvidence[0] || item.detail}`).slice(0, 12),
    rules: finalRules
  };
}

module.exports = {
  buildFinancialMinesweeperPrecheck
};
