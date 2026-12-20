const SAME_DAY_PENDING_CACHE_TTL = 15 * 60 * 1000;

function filingDate(item) {
  return item?.filing?.filingDate || item?.filingDate || "";
}

function buildTodayEarningsCoverage(calendarUniverse, range, rows, diagnostics) {
  const items = (calendarUniverse || [])
    .filter((item) => item.calendarDates?.includes(range.today))
    .map((item) => {
      const event = item.calendarEvents?.find((candidate) => candidate.date === range.today) || {};
      return {
        symbol: item.symbol,
        name: item.name || item.symbol,
        date: range.today,
        time: event.time || "time-not-supplied"
      };
    });
  const releasedSymbols = new Set(
    [...(rows || []), ...(diagnostics?.noPositiveScore || [])]
      .filter((item) => filingDate(item) === range.today)
      .map((item) => item.symbol)
  );
  const preMarket = items.filter((item) => item.time === "time-pre-market");
  const pendingPreMarket = preMarket
    .filter((item) => !releasedSymbols.has(item.symbol))
    .map((item) => ({
      ...item,
      reason:
        "Nasdaq 标记为美股盘前；截至本次刷新未在 SEC 识别到当日 8-K/6-K。美国盘前按纽约时间计算，公司 IR 已发布但 SEC 尚未提交时也会暂时等待。"
    }));
  return {
    date: range.today,
    scheduled: items.length,
    preMarket: preMarket.length,
    secReleased: items.filter((item) => releasedSymbols.has(item.symbol)).length,
    preMarketReleased: preMarket.filter((item) => releasedSymbols.has(item.symbol)).length,
    pendingPreMarket: pendingPreMarket.length,
    pendingItems: pendingPreMarket
  };
}

function rankingCacheIsFreshEnough(cached, now = Date.now()) {
  if (!cached?.generatedAt) return false;
  if (!cached.todayEarningsCoverage?.pendingPreMarket) return true;
  const generatedAt = Date.parse(cached.generatedAt);
  return Number.isFinite(generatedAt) && now - generatedAt <= SAME_DAY_PENDING_CACHE_TTL;
}

module.exports = {
  SAME_DAY_PENDING_CACHE_TTL,
  buildTodayEarningsCoverage,
  rankingCacheIsFreshEnough
};
