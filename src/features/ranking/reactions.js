const { mapLimit } = require("../../core/async");
const { parseDate, toDateOnly, addDays } = require("../../core/date");
const { emitProgress } = require("../../core/progress");
const { ashareSecucodeFromCode } = require("../ashare/market");
const { fetchAshareHistoricalPriceData } = require("../ashare/prices");
const { fetchNasdaqHistoricalPrices } = require("../us/prices");

function pctDisplay(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `${number.toFixed(digits)}%`;
}

function priceReactionLeg(basePoint, targetPoint) {
  if (!basePoint || !targetPoint) return null;
  const baseClose = Number(basePoint.close);
  const targetClose = Number(targetPoint.close);
  if (!Number.isFinite(baseClose) || !Number.isFinite(targetClose) || Math.abs(baseClose) < 1e-9) return null;
  return {
    fromDate: basePoint.date || "",
    toDate: targetPoint.date || "",
    fromClose: baseClose,
    toClose: targetClose,
    pct: (targetClose - baseClose) / Math.abs(baseClose)
  };
}

function buildAnnouncementReaction(eventDate, prices = [], source = "", options = {}) {
  const parsedEventDate = parseDate(eventDate);
  if (!eventDate || !parsedEventDate) {
    return {
      status: "missing",
      conclusion: "缺少披露日",
      note: "没有可用于验证股价反应的财报披露日期",
      source
    };
  }
  const normalizedDate = toDateOnly(parsedEventDate);
  const valid = [...prices]
    .filter((point) => point?.date && Number.isFinite(Number(point.close)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!valid.length) {
    return {
      eventDate: normalizedDate,
      status: "missing",
      conclusion: "缺少行情",
      note: "未取得披露日前后的日线收盘价",
      source
    };
  }

  let eventIndex = -1;
  for (let index = 0; index < valid.length; index += 1) {
    if (valid[index].date <= normalizedDate) eventIndex = index;
  }
  if (eventIndex < 0) eventIndex = valid.findIndex((point) => point.date >= normalizedDate);
  let baseIndex = eventIndex;
  if (options.baseMode === "previous-close" && eventIndex > 0 && valid[eventIndex]?.date >= normalizedDate) {
    baseIndex = eventIndex - 1;
  }
  const basePoint = valid[baseIndex] || null;
  if (!basePoint) {
    return {
      eventDate: normalizedDate,
      status: "missing",
      conclusion: "缺少基准价",
      note: "无法定位披露日对应的交易日收盘价",
      source
    };
  }

  const postStartIndex = options.baseMode === "previous-close" ? Math.max(eventIndex, baseIndex + 1) : baseIndex;
  const legAtOffset = (offset) =>
    postStartIndex + offset >= 0 && postStartIndex + offset < valid.length
      ? priceReactionLeg(basePoint, valid[postStartIndex + offset])
      : null;
  const pre20 =
    baseIndex - 20 >= 0 && baseIndex - 20 < valid.length
      ? priceReactionLeg(valid[baseIndex - 20], basePoint)
      : null;
  const pre60 =
    baseIndex - 60 >= 0 && baseIndex - 60 < valid.length
      ? priceReactionLeg(valid[baseIndex - 60], basePoint)
      : null;
  const post1 = legAtOffset(1);
  const post5 = legAtOffset(5);
  const post20 = legAtOffset(20);
  const latestPoint = valid[valid.length - 1];
  const postLatest =
    latestPoint && latestPoint.date > basePoint.date ? priceReactionLeg(basePoint, latestPoint) : null;
  const postForConclusion = post20 || post5 || postLatest;
  let conclusion = "等待验证";
  let status = "pending";
  if (postForConclusion) {
    const postPct = Number(postForConclusion.pct);
    const prePct = Number(pre20?.pct);
    status = "ok";
    if (Number.isFinite(prePct) && prePct >= 0.15 && postPct <= -0.05) {
      conclusion = "利好兑现";
    } else if (postPct <= -0.15) {
      conclusion = "财报后走弱";
    } else if (postPct <= -0.05) {
      conclusion = "短线承压";
    } else if (postPct >= 0.15) {
      conclusion = "市场继续确认";
    } else if (postPct >= 0.05) {
      conclusion = "温和确认";
    } else {
      conclusion = "中性观察";
    }
  }

  return {
    eventDate: normalizedDate,
    baseDate: basePoint.date,
    baseClose: Number(basePoint.close),
    baseTiming:
      options.baseMode === "previous-close"
        ? "披露前最近交易日收盘"
        : basePoint.date === normalizedDate ? "披露日收盘" : "披露日前最近交易日收盘",
    pre20,
    pre60,
    post1,
    post5,
    post20,
    postLatest,
    latestDate: latestPoint?.date || "",
    latestClose: latestPoint ? Number(latestPoint.close) : null,
    status,
    conclusion,
    note: post20
      ? "已覆盖披露后 20 个交易日"
      : postLatest
        ? "披露后交易日不足 20 个，暂用最新可用交易日"
        : "披露后暂无可用交易日",
    source
  };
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
    riskScore >= 55 && confirmScore >= 70 ||
    confirmScore >= 65 && (Number(pre20) >= 0.25 || Number(pre60) >= 0.35)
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

async function fetchAnnouncementReaction(row, market, force = false) {
  const eventDate = row?.filing?.filingDate || "";
  if (!eventDate) {
    return buildAnnouncementReaction("", [], market === "cn" ? "东方财富日 K" : "Nasdaq historical");
  }
  const event = parseDate(eventDate);
  if (!event) {
    return buildAnnouncementReaction("", [], market === "cn" ? "东方财富日 K" : "Nasdaq historical");
  }
  const fromDate = toDateOnly(addDays(event, -140));
  const endByEvent = toDateOnly(addDays(event, 60));
  const today = toDateOnly(new Date());
  const toDate = endByEvent < today ? endByEvent : today;
  if (toDate < fromDate) {
    return buildAnnouncementReaction(eventDate, [], market === "cn" ? "东方财富日 K" : "Nasdaq historical");
  }
  const priceData =
    market === "cn"
      ? await fetchAshareHistoricalPriceData(ashareSecucodeFromCode(row.symbol), fromDate, toDate, force)
      : {
          prices: await fetchNasdaqHistoricalPrices(row.symbol, fromDate, toDate, force),
          source: "Nasdaq historical daily close"
        };
  return buildAnnouncementReaction(
    eventDate,
    priceData.prices,
    market === "cn" ? priceData.source : "Nasdaq historical daily close",
    { baseMode: row?.filing?.disclosureTiming?.baseMode || "event-close" }
  );
}

async function attachAnnouncementReactions(rows, market, force = false, progress = null) {
  if (!rows?.length) return;
  emitProgress(progress, "price-reaction", `计算财报公告后股价验证：${rows.length} 家`, {
    market,
    rows: rows.length
  });
  let done = 0;
  await mapLimit(rows, 4, async (row) => {
    try {
      row.announcementReaction = await fetchAnnouncementReaction(row, market, force);
      row.announcementPreview = buildAnnouncementPreview(row, row.announcementReaction);
    } catch (error) {
      row.announcementReaction = {
        eventDate: row?.filing?.filingDate || "",
        status: "error",
        conclusion: "行情获取失败",
        note: error.message,
        source: market === "cn" ? "东方财富日 K 收盘价" : "Nasdaq historical daily close"
      };
      row.announcementPreview = buildAnnouncementPreview(row, row.announcementReaction);
    } finally {
      done += 1;
      if (done === 1 || done % 50 === 0 || done === rows.length) {
        emitProgress(progress, "price-reaction", `公告后验证 ${done}/${rows.length} 家`, {
          market,
          done,
          total: rows.length
        });
      }
    }
  });
}

module.exports = {
  buildAnnouncementReaction,
  buildAnnouncementPreview,
  fetchAnnouncementReaction,
  attachAnnouncementReactions
};
