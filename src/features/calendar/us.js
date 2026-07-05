const {
  CALENDAR_TTL,
  NEXT_EARNINGS_TTL,
  NEXT_EARNINGS_LOOKAHEAD_DAYS
} = require("../../config/serviceSettings");
const { fetchNasdaqJson } = require("../../clients/nasdaq");
const { mapLimit } = require("../../core/async");
const { hashKey, readCache, writeCache } = require("../../core/cache");
const { sourceSet } = require("../../core/collections");
const { toDateOnly, addDays, dateRange } = require("../../core/date");
const { normalizeTicker } = require("../../core/symbols");
const { stockUrl, usStockLinks } = require("../us/market");

function emitProgress(progress, stage, message, detail = {}) {
  if (typeof progress === "function") progress({ stage, message, detail });
}

function monthDays(month) {
  const [year, monthIndex] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, monthIndex - 1, 1));
  const days = [];
  for (let day = start; day.getUTCMonth() === monthIndex - 1; day = addDays(day, 1)) {
    days.push(toDateOnly(day));
  }
  return days;
}

function cleanNasdaqRow(row, date) {
  const symbol = normalizeTicker(row.symbol || "");
  return {
    date,
    symbol,
    name: row.name || symbol,
    marketCap: row.marketCap || "",
    time: row.time || "time-not-supplied",
    fiscalQuarterEnding: row.fiscalQuarterEnding || "",
    epsForecast: row.epsForecast || "",
    noOfEsts: row.noOfEsts || "",
    lastYearRptDt: row.lastYearRptDt || "",
    lastYearEPS: row.lastYearEPS || "",
    stockUrl: stockUrl(symbol),
    stockLinks: usStockLinks(symbol),
    nasdaqUrl: `https://www.nasdaq.com/market-activity/stocks/${symbol.toLowerCase()}/earnings`
  };
}

async function fetchCalendarDay(date, force = false) {
  const cacheName = `calendar-day-${date}.json`;
  if (!force) {
    const cached = await readCache(cacheName, CALENDAR_TTL);
    if (cached) return { ...cached, cache: "hit", apiCalls: 0 };
  }
  const url = `https://api.nasdaq.com/api/calendar/earnings?date=${date}`;
  const payload = await fetchNasdaqJson(url);
  const rows = (payload?.data?.rows || []).map((row) => cleanNasdaqRow(row, date));
  const result = { date, rows, fetchedAt: new Date().toISOString() };
  await writeCache(cacheName, result);
  return { ...result, cache: "fresh", apiCalls: 1 };
}

function emptyNextEarnings(source, note = "") {
  return {
    date: "",
    reportDate: "",
    label: "",
    source,
    status: "not-found",
    note
  };
}

function upcomingDateWindow(days = NEXT_EARNINGS_LOOKAHEAD_DAYS) {
  const today = toDateOnly(new Date());
  return {
    start: today,
    end: toDateOnly(addDays(new Date(), days)),
    days: dateRange(today, toDateOnly(addDays(new Date(), days)))
  };
}

async function getNextNasdaqEarningsMap(symbols, force = false, progress = null) {
  const normalizedSymbols = [
    ...new Set((symbols || []).map((symbol) => normalizeTicker(String(symbol || ""))).filter(Boolean))
  ].sort();
  const window = upcomingDateWindow();
  const cacheName = `next-nasdaq-earnings-v1-${window.start}-${NEXT_EARNINGS_LOOKAHEAD_DAYS}-${hashKey(
    normalizedSymbols.join(",")
  )}.json`;
  if (!force) {
    const cached = await readCache(cacheName, NEXT_EARNINGS_TTL);
    if (cached) {
      return {
        ...cached,
        cache: "hit",
        stats: {
          ...(cached.stats || {}),
          apiCalls: 0,
          cachedApiCalls: cached.stats?.apiCalls || 0
        }
      };
    }
  }

  const wanted = new Set(normalizedSymbols);
  const bySymbol = {};
  const fetchFailures = [];
  let calendarDayRequests = 0;
  let apiCalls = 0;
  const batchSize = 10;
  for (let index = 0; index < window.days.length && Object.keys(bySymbol).length < wanted.size; index += batchSize) {
    const batch = window.days.slice(index, index + batchSize);
    emitProgress(
      progress,
      "next-earnings",
      `扫描未来财报日历 ${Math.min(index + batch.length, window.days.length)}/${window.days.length} 天，已匹配 ${Object.keys(bySymbol).length}/${wanted.size} 家`,
      {
        completedDays: index,
        totalDays: window.days.length,
        matchedSymbols: Object.keys(bySymbol).length,
        requestedSymbols: wanted.size,
        from: batch[0],
        to: batch[batch.length - 1]
      }
    );
    calendarDayRequests += batch.length;
    const dayResults = await mapLimit(batch, 5, (date) => fetchCalendarDay(date, force));
    for (const result of dayResults) {
      apiCalls += result?.apiCalls || 0;
      if (result?.error) {
        fetchFailures.push({ date: result.item || "", error: result.error });
        continue;
      }
      for (const row of result?.rows || []) {
        const symbol = normalizeTicker(row.symbol || "");
        if (!wanted.has(symbol) || bySymbol[symbol]) continue;
        bySymbol[symbol] = {
          date: result.date,
          reportDate: row.fiscalQuarterEnding || "",
          label: row.fiscalQuarterEnding ? `${row.fiscalQuarterEnding} 财报` : "财报",
          time: row.time || "",
          epsForecast: row.epsForecast || "",
          source: "Nasdaq earnings calendar",
          status: "scheduled",
          url: row.nasdaqUrl || stockUrl(symbol)
        };
      }
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    bySymbol,
    missing: normalizedSymbols.filter((symbol) => !bySymbol[symbol]),
    stats: {
      source: "Nasdaq earnings calendar",
      method: "future daily calendar scan",
      lookaheadDays: NEXT_EARNINGS_LOOKAHEAD_DAYS,
      startDate: window.start,
      endDate: window.end,
      calendarDayRequests,
      apiCalls,
      requestedSymbols: normalizedSymbols.length,
      matchedSymbols: Object.keys(bySymbol).length,
      fetchFailures
    }
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

async function getCalendarSymbolsForRange(range, force = false, diagnostics = null, progress = null) {
  const days = dateRange(range.start, range.today);
  const dayResults = [];
  const batchSize = 10;
  for (let index = 0; index < days.length; index += batchSize) {
    const batch = days.slice(index, index + batchSize);
    emitProgress(
      progress,
      "calendar",
      `读取 Nasdaq 财报日历 ${Math.min(index + batch.length, days.length)}/${days.length} 天`,
      { completedDays: index, totalDays: days.length, from: batch[0], to: batch[batch.length - 1] }
    );
    const batchResults = await mapLimit(batch, 5, (date) => fetchCalendarDay(date, force));
    dayResults.push(...batchResults);
  }
  const symbols = new Map();
  for (const result of dayResults) {
    if (result?.error) {
      diagnostics?.calendarFetchFailures.push({
        date: result.item || "",
        source: "Nasdaq earnings calendar",
        reason: "日历接口拉取失败，该日期公司无法并入扫描池",
        error: result.error
      });
      continue;
    }
    for (const row of result?.rows || []) {
      const symbol = normalizeTicker(row.symbol || "");
      if (!symbol) continue;
      const existing = symbols.get(symbol) || {
        symbol,
        name: row.name || symbol,
        calendarDates: []
      };
      existing.name = existing.name || row.name || symbol;
      existing.calendarDates = sourceSet(...existing.calendarDates, result.date);
      symbols.set(symbol, existing);
    }
  }
  return [...symbols.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
}

async function getCalendar(month, force = false) {
  const normalizedMonth = month || new Date().toISOString().slice(0, 7);
  const cacheName = `calendar-month-${normalizedMonth}.json`;
  if (!force) {
    const cached = await readCache(cacheName, CALENDAR_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }

  const startedAt = Date.now();
  const days = monthDays(normalizedMonth);
  const dayResults = await mapLimit(days, 5, (date) => fetchCalendarDay(date, force));
  const byDate = {};
  for (const result of dayResults) {
    if (result?.date) byDate[result.date] = result.rows || [];
  }
  const totalEvents = Object.values(byDate).reduce((sum, rows) => sum + rows.length, 0);
  const payload = {
    month: normalizedMonth,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    source: "Nasdaq earnings calendar",
    totalEvents,
    byDate
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = {
  monthDays,
  cleanNasdaqRow,
  fetchCalendarDay,
  emptyNextEarnings,
  upcomingDateWindow,
  getNextNasdaqEarningsMap,
  getCalendarSymbolsForRange,
  getCalendar
};
