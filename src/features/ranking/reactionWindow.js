const { parseDate, toDateOnly } = require("../../core/date");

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

module.exports = {
  priceReactionLeg,
  buildAnnouncementReaction
};
