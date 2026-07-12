const { SEC_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson } = require("../../clients/eastmoney");
const { parseEastmoneyKlineRow } = require("../ashare/prices");
const { hkQuoteSecid } = require("./market");

async function fetchHkHistoricalPriceData(symbol, fromDate, toDate, force = false) {
  const secid = hkQuoteSecid(symbol);
  if (!secid || !fromDate || !toDate) return { prices: [], source: "东方财富港股日 K 收盘价" };
  const params = new URLSearchParams({
    secid,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    klt: "101",
    fqt: "1",
    beg: String(fromDate).replace(/-/g, ""),
    end: String(toDate).replace(/-/g, ""),
    lmt: "200"
  });
  try {
    const payload = await cachedEastmoneyJson(
      `https://push2his.eastmoney.com/api/qt/stock/kline/get?${params.toString()}`,
      force,
      SEC_TTL
    );
    const prices = (payload?.data?.klines || [])
      .map(parseEastmoneyKlineRow)
      .filter((row) => row.date && Number.isFinite(Number(row.close)))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return { prices, source: "东方财富港股日 K 收盘价" };
  } catch {
    return { prices: [], source: "东方财富港股日 K 收盘价" };
  }
}

module.exports = { fetchHkHistoricalPriceData };
