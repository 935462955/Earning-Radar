const { CALENDAR_TTL } = require("../../config/serviceSettings");
const { readCache, writeCache } = require("../../core/cache");
const { fetchWithTimeout } = require("../../core/httpClient");
const { textFromHtmlFragment } = require("../../core/htmlText");
const { toDateOnly } = require("../../core/date");
const { hkCode, hkStockUrl, hkF10Url, fetchHkQuotes, hkMarketCapDisplay } = require("../hk/market");
const { addCalendarEvent, countCalendarEvents, sortCalendarEvents, compareEventsByMarketCapDesc } = require("./shared");

const HK_CALENDAR_VERSION = 2;
const HKEX_BOARD_MEETINGS_URL = "https://www3.hkexnews.hk/reports/bmn/ebmn_c.htm";

function hkexDate(value) {
  const match = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
}

function parseHkBoardMeetings(html) {
  const meetings = [];
  for (const row of String(html || "").matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) =>
      textFromHtmlFragment(cell[1])
    );
    if (cells.length < 6) continue;
    const date = hkexDate(cells[0]);
    const symbol = hkCode(cells[3]);
    if (!date || !symbol) continue;
    meetings.push({ date, symbol, name: cells[2], purpose: cells[4], period: cells[5] });
  }
  return meetings;
}

async function fetchHkBoardMeetings(force = false) {
  const cacheName = `hkex-board-meetings-v${HK_CALENDAR_VERSION}.json`;
  if (!force) {
    const cached = await readCache(cacheName, CALENDAR_TTL);
    if (cached?.meetings) return cached.meetings;
  }
  const response = await fetchWithTimeout(HKEX_BOARD_MEETINGS_URL, {
    timeoutMs: 20000,
    headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" }
  });
  const meetings = parseHkBoardMeetings(await response.text());
  await writeCache(cacheName, { generatedAt: new Date().toISOString(), meetings });
  return meetings;
}

async function getHkCalendar(month, force = false) {
  const normalizedMonth = month || toDateOnly(new Date()).slice(0, 7);
  const cacheName = `hk-calendar-v${HK_CALENDAR_VERSION}-${normalizedMonth}.json`;
  if (!force) {
    const cached = await readCache(cacheName, CALENDAR_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  const startedAt = Date.now();
  const meetings = (await fetchHkBoardMeetings(force)).filter((item) => item.date.startsWith(normalizedMonth));
  const quoteMap = new Map((await fetchHkQuotes(force)).map((item) => [item.symbol, item]));
  const byDate = {};
  for (const item of meetings) {
    const quote = quoteMap.get(item.symbol) || {};
    addCalendarEvent(byDate, {
      ...item,
      name: item.name || quote.name || item.symbol,
      marketCap: hkMarketCapDisplay(quote.marketCap),
      marketCapCurrency: "HK$",
      time: "time-not-supplied",
      fiscalQuarterEnding: item.period,
      metricLabel: item.purpose || "业绩",
      industry: "",
      stockUrl: hkStockUrl(item.symbol),
      nasdaqUrl: HKEX_BOARD_MEETINGS_URL,
      calendarLabel: "港交所日历",
      status: "预计发布",
      eventType: "earningsRelease",
      eventTypeLabel: "预计财报发布",
      eventSummary: [item.purpose, item.period].filter(Boolean).join(" · ")
    });
  }
  sortCalendarEvents(byDate, compareEventsByMarketCapDesc);
  const payload = {
    market: "hk",
    month: normalizedMonth,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    source: "香港交易所董事会会议通知（预计财报发布日期）",
    totalEvents: countCalendarEvents(byDate),
    byDate
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = { HKEX_BOARD_MEETINGS_URL, hkexDate, parseHkBoardMeetings, fetchHkBoardMeetings, getHkCalendar };
