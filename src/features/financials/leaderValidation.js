const LEADER_CHECKS = [
  {
    key: "earningsAcceleration",
    label: "业绩高增速",
    weight: 1.2
  },
  {
    key: "newProductMarket",
    label: "新产品/新市场",
    weight: 1
  },
  {
    key: "marketCeiling",
    label: "赛道天花板",
    weight: 1
  },
  {
    key: "supplyDemandBottleneck",
    label: "供需瓶颈",
    weight: 1.25
  },
  {
    key: "calculatorValidation",
    label: "计算器可验证",
    weight: 1
  },
  {
    key: "managementValidation",
    label: "管理层验证",
    weight: 0.75
  },
  {
    key: "institutionalValidation",
    label: "机构/筹码验证",
    weight: 0.8
  }
];

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function pct(value) {
  const number = finiteNumber(value);
  if (number == null) return "--";
  return `${(number * 100).toFixed(Math.abs(number) >= 1 ? 0 : 1)}%`;
}

function ratioChange(current, previous) {
  const currentValue = finiteNumber(current);
  const previousValue = finiteNumber(previous);
  if (currentValue == null || previousValue == null || Math.abs(previousValue) < 1) return null;
  return (currentValue - previousValue) / Math.abs(previousValue);
}

function money(value, payload) {
  const number = finiteNumber(value);
  if (number == null) return "--";
  const divisor = payload?.unitDivisor || 1;
  const label = payload?.unitLabel || "";
  return `${(number / divisor).toLocaleString("zh-CN", {
    maximumFractionDigits: Math.abs(number / divisor) >= 100 ? 0 : 2
  })}${label}`;
}

function pointLabel(point = {}) {
  return point.periodLabel || (point.quarter ? `${point.year}Q${point.quarter}` : String(point.year || point.date || ""));
}

function sortPoints(points = []) {
  return points
    .filter((point) => point && point.year)
    .slice()
    .sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return (a.quarter || 0) - (b.quarter || 0);
    });
}

function priorYearPoint(points, latest) {
  if (!latest) return null;
  if (latest.quarter) {
    return points.find((point) => point.year === latest.year - 1 && point.quarter === latest.quarter) || null;
  }
  return points.find((point) => point.year === latest.year - 1 && !point.quarter) || null;
}

function latestUnreportedForecast(payload, latestPoint) {
  return (payload.performanceForecasts || [])
    .filter((forecast) => forecast?.reportDate && (!latestPoint?.date || forecast.reportDate > latestPoint.date))
    .slice()
    .sort((a, b) => String(a.reportDate).localeCompare(String(b.reportDate)))
    .pop() || null;
}

function forecastRange(metric, payload) {
  if (!metric) return "--";
  const lower = finiteNumber(metric.lower);
  const upper = finiteNumber(metric.upper);
  if (lower != null && upper != null && lower !== upper) return `${money(lower, payload)}至${money(upper, payload)}`;
  return money(finiteNumber(metric.midpoint) ?? lower ?? upper, payload);
}

function forecastGrowthRange(metric) {
  if (!metric) return "--";
  const lower = finiteNumber(metric.growthLower);
  const upper = finiteNumber(metric.growthUpper);
  if (lower != null && upper != null && lower !== upper) return `${lower.toFixed(1)}%至${upper.toFixed(1)}%`;
  const midpoint = finiteNumber(metric.growthMidpoint) ?? lower ?? upper;
  return midpoint == null ? "--" : `${midpoint.toFixed(1)}%`;
}

function scoreStatus(score, missing = [], risks = []) {
  const number = finiteNumber(score) || 0;
  if (risks.length && number < 45) return "不通过";
  if (missing.length && number < 55) return "缺证据";
  if (number >= 80) return "通过";
  if (number >= 62) return "部分通过";
  if (number >= 45) return "待验证";
  return "不通过";
}

function check(key, score, summary, evidence = [], missingEvidence = [], risks = []) {
  const item = LEADER_CHECKS.find((entry) => entry.key === key) || { key, label: key, weight: 1 };
  return {
    key,
    label: item.label,
    score: Math.max(0, Math.min(100, Math.round(finiteNumber(score) || 0))),
    status: scoreStatus(score, missingEvidence, risks),
    summary,
    evidence: evidence.filter(Boolean).slice(0, 6),
    missingEvidence: missingEvidence.filter(Boolean).slice(0, 6),
    risks: risks.filter(Boolean).slice(0, 6)
  };
}

function latestMarketCap(payload, latestPoint) {
  return (
    finiteNumber(payload?.latestMarketCap?.value) ||
    finiteNumber(payload?.latestMarketCap?.marketCap) ||
    finiteNumber(latestPoint?.marketCap)
  );
}

function shareholderEvidence(payload) {
  const trend = (payload.shareholderTrend || [])
    .filter((point) => point.date && finiteNumber(point.shareholderCount) != null)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (trend.length < 2) {
    return {
      score: 35,
      evidence: [],
      missing: ["缺少连续股东人数或机构持仓趋势，无法验证筹码集中和长线资金进场。"],
      risks: []
    };
  }
  const latest = trend[trend.length - 1];
  const previous = trend[trend.length - 2];
  const change = ratioChange(latest.shareholderCount, previous.shareholderCount);
  const evidence = [
    `股东人数 ${previous.date} 为 ${Number(previous.shareholderCount).toLocaleString("zh-CN")} 户，${latest.date} 为 ${Number(
      latest.shareholderCount
    ).toLocaleString("zh-CN")} 户，环比 ${pct(change)}。`
  ];
  if (change != null && change < -0.05) {
    return {
      score: 70,
      evidence,
      missing: ["仍需补充北向、社保、公募、机构调研频次和盈利预测上修证据。"],
      risks: []
    };
  }
  if (change != null && change > 0.08) {
    return {
      score: 42,
      evidence,
      missing: ["仍需补充机构持仓和调研热度数据。"],
      risks: ["股东人数上升，筹码集中度未得到验证。"]
    };
  }
  return {
    score: 55,
    evidence,
    missing: ["股东人数变化不明显，仍需补充机构持仓、调研频次和研报覆盖。"],
    risks: []
  };
}

function buildFinancialLeaderValidation(payload = {}) {
  const points = sortPoints(payload.quarterly?.length ? payload.quarterly : payload.annual || []);
  const latest = points[points.length - 1] || null;
  const previous = points[points.length - 2] || null;
  const priorYear = priorYearPoint(points, latest);
  const latestForecast = latestUnreportedForecast(payload, latest);
  const evidence = [];
  const missingEvidence = [];
  const killSwitches = [];
  const watchItems = [];

  if (!latest) {
    return {
      version: 1,
      generatedAt: new Date().toISOString(),
      framework: "十倍股启动初期七项验证",
      score: 0,
      level: "缺少财务数据",
      summary: "没有可用报告期，无法进行七项验证。",
      checks: LEADER_CHECKS.map((item) =>
        check(item.key, 0, "缺少财务数据。", [], ["需要先获取历史财务报表。"], [])
      ),
      killSwitches: [],
      missingEvidence: ["需要先获取历史财务报表。"],
      watchItems: [],
      methodology: "本面板基于结构化财务数据做初筛，不替代公告、调研、行业数据和估值数据核验。"
    };
  }

  const revenueYoy = ratioChange(latest.revenue, priorYear?.revenue);
  const revenueQoq = ratioChange(latest.revenue, previous?.revenue);
  const netIncomeYoy = ratioChange(latest.netIncome, priorYear?.netIncome);
  const netIncomeQoq = ratioChange(latest.netIncome, previous?.netIncome);
  const operatingCashFlowYoy = ratioChange(latest.operatingCashFlow, priorYear?.operatingCashFlow);
  const accountsReceivableYoy = ratioChange(latest.accountsReceivable, priorYear?.accountsReceivable);
  const inventoryYoy = ratioChange(latest.inventory, priorYear?.inventory);
  const contractLiabilitiesYoy = ratioChange(latest.contractLiabilities, priorYear?.contractLiabilities);
  const marketCap = latestMarketCap(payload, latest);
  const netMargin = finiteNumber(latest.netIncome) != null && finiteNumber(latest.revenue)
    ? finiteNumber(latest.netIncome) / Math.abs(finiteNumber(latest.revenue) || 1)
    : null;

  let earningsScore = 35;
  const earningsEvidence = [];
  const earningsMissing = [];
  const earningsRisks = [];
  const forecastNetIncome = latestForecast?.metrics?.netIncome || null;
  const forecastAdjustedNetIncome = latestForecast?.metrics?.adjustedNetIncome || null;
  const forecastRevenue = latestForecast?.metrics?.revenue || null;
  if (latestForecast) {
    if (forecastRevenue) {
      earningsEvidence.push(
        `${latestForecast.periodLabel}营业收入预告 ${forecastRange(forecastRevenue, payload)}，同比 ${forecastGrowthRange(forecastRevenue)}。`
      );
    }
    if (forecastNetIncome) {
      earningsEvidence.push(
        `${latestForecast.periodLabel}归母净利润预告 ${forecastRange(forecastNetIncome, payload)}，同比 ${forecastGrowthRange(forecastNetIncome)}，类型“${latestForecast.type || "未注明"}”。`
      );
      const growth = finiteNumber(forecastNetIncome.growthMidpoint);
      if (growth != null && growth >= 50) earningsScore += 25;
      else if (growth != null && growth >= 20) earningsScore += 14;
      else if (growth != null && growth < 0) earningsRisks.push("最新归母净利润预告同比下滑。");
    } else {
      earningsMissing.push(`${latestForecast.periodLabel}未披露归母净利润预告区间。`);
    }
    if (forecastAdjustedNetIncome) {
      earningsEvidence.push(
        `${latestForecast.periodLabel}扣非净利润预告 ${forecastRange(forecastAdjustedNetIncome, payload)}，同比 ${forecastGrowthRange(forecastAdjustedNetIncome)}。`
      );
      const adjustedGrowth = finiteNumber(forecastAdjustedNetIncome.growthMidpoint);
      if (adjustedGrowth != null && adjustedGrowth < 0) earningsRisks.push("最新扣非净利润预告同比下滑。");
    } else {
      earningsMissing.push(`${latestForecast.periodLabel}未披露扣非净利润预告区间，主业驱动仍需结合公告正文判断。`);
    }
  }
  if (revenueYoy != null) {
    earningsEvidence.push(`${pointLabel(latest)} 营收同比 ${pct(revenueYoy)}，营收 ${money(latest.revenue, payload)}。`);
    if (revenueYoy >= 0.5) earningsScore += 20;
    else if (revenueYoy >= 0.2) earningsScore += 12;
    else if (revenueYoy < 0) earningsRisks.push("营收同比下滑，不能支持高增速验证。");
  } else {
    earningsMissing.push("缺少可比同期营收，无法判断营收同比。");
  }
  if (netIncomeYoy != null) {
    earningsEvidence.push(`${pointLabel(latest)} 归母/净利润同比 ${pct(netIncomeYoy)}，净利润 ${money(latest.netIncome, payload)}。`);
    if (netIncomeYoy >= 0.5) earningsScore += 25;
    else if (netIncomeYoy >= 0.2) earningsScore += 12;
    else if (netIncomeYoy < 0) earningsRisks.push("净利润同比下滑，不能支持高增速验证。");
  } else {
    earningsMissing.push("缺少可比同期净利润，无法判断净利润同比。");
  }
  if (revenueQoq != null || netIncomeQoq != null) {
    earningsEvidence.push(`环比：营收 ${pct(revenueQoq)}，净利润 ${pct(netIncomeQoq)}。`);
    if ((revenueQoq || 0) > 0 && (netIncomeQoq || 0) > 0) earningsScore += 10;
  } else {
    earningsMissing.push("缺少上一报告期数据，无法验证环比加速。");
  }
  if (finiteNumber(latest.operatingCashFlow) != null && finiteNumber(latest.netIncome) != null && latest.operatingCashFlow < 0 && latest.netIncome > 0) {
    earningsRisks.push("净利润为正但经营现金流为负，需要排查应收、存货和收入确认质量。");
  }

  const newProductEvidence = [];
  const newProductMissing = [
    "结构化财务数据无法直接证明新品、头部客户验证、新市场打开或政策/巨头大单落地，需要公告、调研纪要和订单资料补证。"
  ];
  let newProductScore = 40;
  if (revenueYoy != null && revenueYoy >= 0.5) {
    newProductScore += 10;
    newProductEvidence.push("营收高增可能对应新品/新市场放量，但需要正文证据确认来源。");
  }

  const ceilingEvidence = [];
  const ceilingMissing = [
    "缺少行业渗透率、市场空间、公司市占率和可复制下游场景数据，赛道天花板只能作为待验证项。"
  ];
  let ceilingScore = 45;
  if (marketCap != null) {
    ceilingEvidence.push(`最新/报告期市值约 ${money(marketCap, payload)}。`);
    if (payload.market === "cn" && marketCap > 50_000_000_000) {
      ceilingScore -= 8;
      killSwitches.push("A股市值已超过 500 亿元，若目标是十倍空间，需要更严格验证市场天花板和利润弹性。");
    } else if (payload.market === "cn") {
      ceilingScore += 8;
    }
  } else {
    ceilingMissing.push("缺少最新市值，无法判断起步市值和空间约束。");
  }

  let supplyScore = 35;
  const supplyEvidence = [];
  const supplyMissing = [
    "缺少满产、交付周期拉长、涨价、配额供应、排产饱满等文字或行业价格库存硬证据。"
  ];
  const supplyRisks = [];
  if (contractLiabilitiesYoy != null) {
    supplyEvidence.push(`合同负债/预收款同比 ${pct(contractLiabilitiesYoy)}，余额 ${money(latest.contractLiabilities, payload)}。`);
    if (contractLiabilitiesYoy > 0.3) supplyScore += 20;
    if (contractLiabilitiesYoy < -0.2) supplyRisks.push("合同负债/预收款下滑，客户预付锁产能证据偏弱。");
  } else {
    supplyMissing.push("缺少合同负债/预收款同比，无法验证客户预付锁产能。");
  }
  if (inventoryYoy != null) {
    supplyEvidence.push(`存货同比 ${pct(inventoryYoy)}，余额 ${money(latest.inventory, payload)}。`);
    if (inventoryYoy > 0.2 && revenueYoy != null && revenueYoy > 0.2) supplyScore += 8;
    if (inventoryYoy > (revenueYoy || 0) + 0.5 && !(contractLiabilitiesYoy > 0.2)) {
      supplyRisks.push("存货增速显著高于营收且预收未同步增强，需排查积压而非备货。");
    }
  }
  if (accountsReceivableYoy != null && revenueYoy != null && accountsReceivableYoy > revenueYoy + 0.4) {
    supplyRisks.push("应收账款增速明显高于营收，需排查赊销冲收入。");
  }

  let calculatorScore = 40;
  const calculatorEvidence = [];
  const calculatorMissing = [
    "缺少公司市占率、单品单价、毛利率、产能利用率和客户订单拆分，尚不能完成 2-3 年利润测算。"
  ];
  if (finiteNumber(latest.revenue) != null && finiteNumber(latest.netIncome) != null) {
    calculatorScore += 15;
    calculatorEvidence.push(`可计算净利率约 ${pct(netMargin)}，营收 ${money(latest.revenue, payload)}、净利润 ${money(latest.netIncome, payload)}。`);
  }
  if (marketCap != null && finiteNumber(latest.netIncome) != null && latest.netIncome > 0) {
    calculatorScore += 10;
    calculatorEvidence.push(`市值/单期净利润约 ${(marketCap / latest.netIncome).toFixed(1)} 倍，仍需按全年化和周期口径校验。`);
  }
  if (finiteNumber(latest.freeCashFlow) != null) {
    calculatorEvidence.push(`自由现金流 ${money(latest.freeCashFlow, payload)}。`);
  }

  const managementEvidence = [];
  const managementMissing = [
    "缺少实控人/高管增持、减持、股权激励、回购和锁定期数据；管理层验证需另查公告。"
  ];
  const managementRisks = [];
  const managementScore = 30;

  const shareholder = shareholderEvidence(payload);

  if (finiteNumber(latest.debtAssetRatio) != null && latest.debtAssetRatio > 0.75) {
    killSwitches.push(`资产负债率 ${pct(latest.debtAssetRatio)} 偏高，需要先排查财务杠杆风险。`);
  }
  if (operatingCashFlowYoy != null && operatingCashFlowYoy < -0.5 && finiteNumber(latest.netIncome) > 0) {
    killSwitches.push("经营现金流同比明显恶化但利润增长，需优先排查利润质量。");
  }
  if (supplyRisks.length) watchItems.push("后续重点看合同负债、存货结构、应收回款、产能利用率和价格趋势。");
  if (earningsRisks.length) watchItems.push("后续重点看扣非利润、经营现金流和一次性收益。");
  watchItems.push("补充公告、调研纪要、行业价格/库存、招投标、机构持仓后再升级确定性。");

  const checks = [
    check(
      "earningsAcceleration",
      earningsScore,
      "验证扣非/归母利润是否连续两个季度加速，并排除一次性收益和赊销冲收入。",
      earningsEvidence,
      earningsMissing,
      earningsRisks
    ),
    check("newProductMarket", newProductScore, "验证是否有新品、新市场、国产替代、海外打开或巨头订单。", newProductEvidence, newProductMissing, []),
    check("marketCeiling", ceilingScore, "验证赛道渗透率是否处在 5%-25% 甜蜜点，以及长期空间是否足够大。", ceilingEvidence, ceilingMissing, []),
    check("supplyDemandBottleneck", supplyScore, "验证满产、排队、涨价、预收锁产能和供给扩张周期。", supplyEvidence, supplyMissing, supplyRisks),
    check("calculatorValidation", calculatorScore, "验证能否用需求、份额、单价、毛利率和产能推演未来利润。", calculatorEvidence, calculatorMissing, []),
    check("managementValidation", managementScore, "验证实控人/高管是否真金白银增持，是否存在大额减持。", managementEvidence, managementMissing, managementRisks),
    check("institutionalValidation", shareholder.score, "验证机构偏好、股东户数、北向/公募/社保和研报覆盖趋势。", shareholder.evidence, shareholder.missing, shareholder.risks)
  ];

  const weighted = checks.reduce(
    (acc, item) => {
      const checkDef = LEADER_CHECKS.find((entry) => entry.key === item.key) || { weight: 1 };
      return {
        score: acc.score + item.score * checkDef.weight,
        weight: acc.weight + checkDef.weight
      };
    },
    { score: 0, weight: 0 }
  );
  const score = Math.round(weighted.score / Math.max(1, weighted.weight));
  const level =
    killSwitches.length && score < 70
      ? "先排雷"
      : score >= 78
        ? "重点验证候选"
        : score >= 62
          ? "跟踪候选"
          : score >= 45
            ? "资料待补"
            : "暂不通过";

  for (const item of checks) {
    missingEvidence.push(...item.missingEvidence.map((entry) => `${item.label}: ${entry}`));
    evidence.push(...item.evidence.map((entry) => `${item.label}: ${entry}`));
  }

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    framework: "十倍股启动初期七项验证",
    latestPeriod: latestForecast?.periodLabel || pointLabel(latest),
    score,
    level,
    summary: `基于 ${pointLabel(latest)} 已披露财务${latestForecast ? `及 ${latestForecast.periodLabel}` : ""}初筛，当前为“${level}”。强项和缺口需要继续用公告、调研、行业数据、估值和机构持仓补证。`,
    checks,
    killSwitches,
    missingEvidence: [...new Set(missingEvidence)].slice(0, 18),
    evidence: [...new Set(evidence)].slice(0, 18),
    watchItems: [...new Set(watchItems)].slice(0, 8),
    methodology:
      "本面板基于结构化财务、A股业绩预告与股东人数数据做初筛；预告区间与已披露实际值严格区分。七项标准中的新品/市场、赛道渗透率、满产排队、管理层增减持、机构持仓等仍需要公告、调研、行业数据库和交易数据补证。"
  };
}

module.exports = {
  LEADER_CHECKS,
  buildFinancialLeaderValidation
};
