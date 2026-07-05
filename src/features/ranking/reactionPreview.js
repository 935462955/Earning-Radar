function pctDisplay(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `${number.toFixed(digits)}%`;
}

function metricPreviewGrowth(metric) {
  if (!metric) return null;
  if (metric.turnaround) return 1;
  if (metric.growthPct == null) return null;
  const value = Number(metric.growthPct);
  return Number.isFinite(value) ? value : null;
}

function hasPositiveCashFlowMetric(metric) {
  const current = Number(metric?.current?.value);
  return Number.isFinite(current) && current > 0;
}

function addPreviewReason(bucket, text) {
  if (text && !bucket.includes(text)) bucket.push(text);
}

function buildAnnouncementPreview(row, reaction) {
  const eventLabel = row?.sourceType === "forecast" ? "预告" : "财报";
  const isForecast = row?.sourceType === "forecast";
  if (!reaction || reaction.status === "missing" || reaction.status === "error") {
    return {
      status: "missing",
      conclusion: "缺少前置数据",
      tone: "missing",
      confidence: 0,
      riskScore: 0,
      confirmScore: 0,
      reasons: [reaction?.note || "没有可用于公告当日预判的披露日或行情数据"],
      source: `${eventLabel}前涨幅 + ${eventLabel}质量规则`
    };
  }

  const riskReasons = [];
  const confirmReasons = [];
  let riskScore = 0;
  let confirmScore = 0;
  const pre20 = Number(reaction.pre20?.pct);
  const pre60 = Number(reaction.pre60?.pct);
  const score = Number(row.score);
  const revenueGrowth = metricPreviewGrowth(row.metrics?.revenue);
  const netIncomeGrowth = metricPreviewGrowth(row.metrics?.netIncome);
  const cashFlowGrowth = metricPreviewGrowth(row.metrics?.operatingCashFlow);
  const grossMarginDelta = Number(row.metrics?.grossMarginDelta);
  const operatingMarginDelta = Number(row.metrics?.operatingMarginDelta);
  const signalLabels = new Set((row.signals || []).map((signal) => signal.label));
  const strongSignalLabels = [
    "产品供不应求",
    "供给偏紧",
    "需求旺盛",
    "产品价格中枢持续上涨",
    "行业高景气度上行",
    "营收高增长",
    "净利高增长"
  ];
  const strongSignalCount = strongSignalLabels.filter((label) => signalLabels.has(label)).length;
  const weakSignalCount = ["需求改善"].filter((label) => signalLabels.has(label)).length;

  if (Number.isFinite(pre20)) {
    if (pre20 >= 0.3) {
      riskScore += 45;
      addPreviewReason(riskReasons, `${eventLabel}前20交易日已大涨 ${pctDisplay(pre20 * 100, 1)}`);
    } else if (pre20 >= 0.15) {
      riskScore += 24;
      addPreviewReason(riskReasons, `${eventLabel}前20交易日上涨 ${pctDisplay(pre20 * 100, 1)}`);
    } else if (pre20 >= 0.08) {
      riskScore += 12;
      addPreviewReason(riskReasons, `${eventLabel}前20交易日已有一定涨幅 ${pctDisplay(pre20 * 100, 1)}`);
    } else if (pre20 <= -0.08) {
      confirmScore += 10;
      addPreviewReason(confirmReasons, `${eventLabel}前20交易日未提前上涨，预期差空间更大`);
    }
  }
  if (Number.isFinite(pre60)) {
    if (pre60 >= 0.5) {
      riskScore += 35;
      addPreviewReason(riskReasons, `${eventLabel}前60交易日涨幅过高 ${pctDisplay(pre60 * 100, 1)}`);
    } else if (pre60 >= 0.3) {
      riskScore += 22;
      addPreviewReason(riskReasons, `${eventLabel}前60交易日明显上涨 ${pctDisplay(pre60 * 100, 1)}`);
    } else if (pre60 <= 0.02) {
      confirmScore += 8;
      addPreviewReason(confirmReasons, `${eventLabel}前60交易日未明显提前交易利好`);
    }
  }

  if (Number.isFinite(score)) {
    if (score >= 90) {
      confirmScore += 24;
      addPreviewReason(confirmReasons, `${eventLabel}亮眼度 ${score}，基本面信号很强`);
    } else if (score >= 75) {
      confirmScore += 18;
      addPreviewReason(confirmReasons, `${eventLabel}亮眼度 ${score}，基本面信号较强`);
    } else if (score < 45) {
      riskScore += 12;
      addPreviewReason(riskReasons, `${eventLabel}亮眼度仅 ${score}，业绩惊喜不足`);
    }
  }
  if (Number.isFinite(revenueGrowth)) {
    if (revenueGrowth >= 1) {
      confirmScore += 18;
      addPreviewReason(confirmReasons, "营收同比翻倍");
    } else if (revenueGrowth >= 0.5) {
      confirmScore += 12;
      addPreviewReason(confirmReasons, "营收同比>50%");
    } else if (!isForecast && revenueGrowth < 0.1) {
      riskScore += 8;
      addPreviewReason(riskReasons, "营收增长不强");
    }
  }
  if (row.metrics?.netIncome?.turnaround) {
    confirmScore += 12;
    addPreviewReason(confirmReasons, "净利润扭亏");
  } else if (Number.isFinite(netIncomeGrowth)) {
    if (netIncomeGrowth >= 10) {
      confirmScore += 28;
      addPreviewReason(confirmReasons, `净利润同比暴增 ${pctDisplay(netIncomeGrowth * 100, 1)}`);
    } else if (netIncomeGrowth >= 3) {
      confirmScore += 23;
      addPreviewReason(confirmReasons, `净利润同比大幅增长 ${pctDisplay(netIncomeGrowth * 100, 1)}`);
    } else if (netIncomeGrowth >= 1) {
      confirmScore += 18;
      addPreviewReason(confirmReasons, "净利润同比翻倍");
    } else if (netIncomeGrowth >= 0.5) {
      confirmScore += 12;
      addPreviewReason(confirmReasons, "净利润同比>50%");
    } else if (netIncomeGrowth < 0.1) {
      riskScore += 8;
      addPreviewReason(riskReasons, "净利润增长不强");
    }
  }
  if (Number.isFinite(operatingMarginDelta) && operatingMarginDelta >= 0.02) {
    confirmScore += operatingMarginDelta >= 0.05 ? 14 : 8;
    addPreviewReason(confirmReasons, `经营利润率提升 ${(operatingMarginDelta * 100).toFixed(1)}pct`);
  } else if (Number.isFinite(grossMarginDelta) && grossMarginDelta >= 0.02) {
    confirmScore += grossMarginDelta >= 0.05 ? 12 : 7;
    addPreviewReason(confirmReasons, `毛利率提升 ${(grossMarginDelta * 100).toFixed(1)}pct`);
  }
  if (row.metrics?.operatingCashFlow?.turnaround) {
    confirmScore += 10;
    addPreviewReason(confirmReasons, "经营现金流扭亏");
  } else if (Number.isFinite(cashFlowGrowth) && cashFlowGrowth >= 0.25) {
    confirmScore += cashFlowGrowth >= 1 ? 12 : 8;
    addPreviewReason(confirmReasons, "经营现金流同比改善");
  } else if (hasPositiveCashFlowMetric(row.metrics?.operatingCashFlow)) {
    confirmScore += 5;
    addPreviewReason(confirmReasons, "经营现金流为正");
  }
  if (strongSignalCount) {
    confirmScore += Math.min(20, strongSignalCount * 8);
    addPreviewReason(confirmReasons, `命中 ${strongSignalCount} 个景气度/高增长信号`);
  }
  if (weakSignalCount) {
    confirmScore += Math.min(8, weakSignalCount * 5);
    addPreviewReason(confirmReasons, `命中 ${weakSignalCount} 个需求改善信号`);
  }
  if (!strongSignalCount && !weakSignalCount && Number.isFinite(pre20) && pre20 >= 0.15) {
    riskScore += 8;
    addPreviewReason(riskReasons, "股价已涨但缺少明确景气度信号");
  }

  let conclusion = "预期差中性";
  let tone = "neutral";
  if (riskScore >= 58 && confirmScore < 55) {
    conclusion = "利好兑现风险高";
    tone = "bad";
  } else if (confirmScore >= 78 && riskScore <= 45) {
    conclusion = "继续确认概率高";
    tone = "good";
  } else if (
    (riskScore >= 55 && confirmScore >= 70) ||
    (confirmScore >= 65 && (Number(pre20) >= 0.25 || Number(pre60) >= 0.35))
  ) {
    conclusion = "强势确认但波动高";
    tone = "neutral";
  } else if (confirmScore >= 62) {
    conclusion = "偏继续确认";
    tone = "good";
  } else if (riskScore >= 45) {
    conclusion = "兑现风险偏高";
    tone = "bad";
  }

  const evidenceCount = [
    Number.isFinite(pre20),
    Number.isFinite(pre60),
    Number.isFinite(score),
    Number.isFinite(revenueGrowth),
    Number.isFinite(netIncomeGrowth) || row.metrics?.netIncome?.turnaround,
    Number.isFinite(operatingMarginDelta) || Number.isFinite(grossMarginDelta),
    row.metrics?.operatingCashFlow?.current,
    strongSignalCount > 0
  ].filter(Boolean).length;
  const confidence = Math.min(90, Math.max(25, 25 + evidenceCount * 8 + Math.min(18, Math.abs(confirmScore - riskScore) / 2)));

  return {
    status: "ok",
    conclusion,
    tone,
    confidence: Math.round(confidence),
    riskScore: Math.round(riskScore),
    confirmScore: Math.round(confirmScore),
    pre20: reaction.pre20 || null,
    pre60: reaction.pre60 || null,
    reasons: [...confirmReasons.slice(0, 4), ...riskReasons.slice(0, 4)],
    confirmReasons,
    riskReasons,
    source: `${eventLabel}前涨幅 + ${eventLabel}质量 + 现金流/利润率 + 景气度信号规则`,
    note: "仅使用披露日前/披露日可见数据做早期预判，需结合后续交易验证"
  };
}

module.exports = {
  pctDisplay,
  metricPreviewGrowth,
  hasPositiveCashFlowMetric,
  buildAnnouncementPreview
};
