const { RANKING_DISCLOSURE_LOOKBACK_DAYS } = require("../../config/serviceSettings");
const { toDateOnly, toChinaDateOnly, parseDate, addDays } = require("../../core/date");

function quarterRange(now = new Date()) {
  const month = now.getUTCMonth();
  const startMonth = Math.floor(month / 3) * 3;
  const start = new Date(Date.UTC(now.getUTCFullYear(), startMonth, 1));
  const end = addDays(new Date(Date.UTC(now.getUTCFullYear(), startMonth + 3, 1)), -1);
  return {
    label: `${now.getUTCFullYear()} Q${Math.floor(month / 3) + 1}`,
    start: toDateOnly(start),
    end: toDateOnly(end),
    today: toDateOnly(now)
  };
}

function recentDisclosureRange(now = new Date(), lookbackDays = RANKING_DISCLOSURE_LOOKBACK_DAYS) {
  const today = toChinaDateOnly(now);
  const start = toDateOnly(addDays(parseDate(today) || now, -lookbackDays));
  return {
    label: `最近 ${lookbackDays} 天已披露财报`,
    start,
    end: today,
    today,
    lookbackDays
  };
}

function reportingFrame(now = new Date()) {
  const currentQuarter = Math.floor(now.getUTCMonth() / 3) + 1;
  const quarter = currentQuarter === 1 ? 4 : currentQuarter - 1;
  const year = currentQuarter === 1 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  return {
    frame: `CY${year}Q${quarter}`,
    priorFrame: `CY${year - 1}Q${quarter}`,
    label: `${year} Q${quarter}`
  };
}

module.exports = {
  quarterRange,
  recentDisclosureRange,
  reportingFrame
};
