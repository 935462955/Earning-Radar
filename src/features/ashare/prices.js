const { DAY, SEC_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson } = require("../../clients/eastmoney");
const { cachedPublicText } = require("../../clients/web");
const { parseDate } = require("../../core/date");
const { finiteOrNull } = require("../../core/number");
const { ashareQuoteSecid } = require("./market");

function parseEastmoneyKlineRow(row) {
  const parts = String(row || "").split(",");
  return {
    date: parts[0] || "",
    open: finiteOrNull(parts[1]),
    close: finiteOrNull(parts[2]),
    high: finiteOrNull(parts[3]),
    low: finiteOrNull(parts[4]),
    volume: finiteOrNull(parts[5]),
    amount: finiteOrNull(parts[6]),
    amplitudePct: finiteOrNull(parts[7]),
    changePct: finiteOrNull(parts[8]),
    change: finiteOrNull(parts[9]),
    turnoverPct: finiteOrNull(parts[10])
  };
}

function sinaAshareSymbol(secucode) {
  const code = String(secucode || "").slice(0, 6);
  if (!code) return "";
  if (String(secucode).endsWith(".SH")) return `sh${code}`;
  if (String(secucode).endsWith(".BJ")) return `bj${code}`;
  return `sz${code}`;
}

function parseSinaKlineRows(text) {
  const match = String(text || "").match(/\((\[[\s\S]*\])\)\s*;?\s*$/);
  if (!match) return [];
  try {
    const rows = JSON.parse(match[1]);
    return rows
      .map((row) => ({
        date: row.day || row.date || "",
        open: finiteOrNull(row.open),
        close: finiteOrNull(row.close),
        high: finiteOrNull(row.high),
        low: finiteOrNull(row.low),
        volume: finiteOrNull(row.volume),
        amount: null,
        amplitudePct: null,
        changePct: null,
        change: null,
        turnoverPct: null
      }))
      .filter((row) => row.date && Number.isFinite(Number(row.close)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  } catch {
    return [];
  }
}

async function fetchAshareHistoricalPrices(secucode, fromDate, toDate, force = false) {
  const secid = ashareQuoteSecid(secucode);
  if (!secid || !fromDate || !toDate) return [];
  const params = new URLSearchParams({
    secid,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    klt: "101",
    fqt: "1",
    beg: String(fromDate).replace(/-/g, ""),
    end: String(toDate).replace(/-/g, ""),
    lmt: "160"
  });
  try {
    const payload = await cachedEastmoneyJson(
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?${params.toString()}`,
      force,
      SEC_TTL
    );
    return (payload?.data?.klines || [])
      .map(parseEastmoneyKlineRow)
      .filter((row) => row.date && Number.isFinite(Number(row.close)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  } catch {
    return [];
  }
}

async function fetchSinaAshareHistoricalPrices(secucode, fromDate, toDate, force = false) {
  const symbol = sinaAshareSymbol(secucode);
  if (!symbol || !fromDate || !toDate) return [];
  const from = parseDate(fromDate);
  const to = parseDate(toDate);
  const calendarDays = from && to ? Math.max(1, Math.ceil((to - from) / DAY) + 1) : 180;
  const datalen = Math.min(420, Math.max(160, Math.ceil(calendarDays * 1.8)));
  const url = `https://quotes.sina.cn/cn/api/jsonp_v2.php/var%20_=_/CN_MarketDataService.getKLineData?symbol=${encodeURIComponent(
    symbol
  )}&scale=240&ma=no&datalen=${datalen}`;
  try {
    const text = await cachedPublicText(url, force, SEC_TTL, {
      Accept: "application/javascript,text/javascript,text/plain,*/*",
      Referer: "https://finance.sina.com.cn/"
    });
    return parseSinaKlineRows(text).filter((row) => row.date >= fromDate && row.date <= toDate);
  } catch {
    return [];
  }
}

async function fetchAshareHistoricalPriceData(secucode, fromDate, toDate, force = false) {
  const eastmoneyPrices = await fetchAshareHistoricalPrices(secucode, fromDate, toDate, force);
  if (eastmoneyPrices.length) {
    return { prices: eastmoneyPrices, source: "东方财富日 K 收盘价" };
  }
  const sinaPrices = await fetchSinaAshareHistoricalPrices(secucode, fromDate, toDate, force);
  if (sinaPrices.length) {
    return { prices: sinaPrices, source: "新浪财经日 K 收盘价" };
  }
  return { prices: [], source: "东方财富/新浪日 K 收盘价" };
}

module.exports = {
  parseEastmoneyKlineRow,
  sinaAshareSymbol,
  parseSinaKlineRows,
  fetchAshareHistoricalPrices,
  fetchSinaAshareHistoricalPrices,
  fetchAshareHistoricalPriceData
};
