const { DAY } = require("../../config/serviceSettings");
const { cachedNasdaqJson } = require("../../clients/nasdaq");
const { usStockSymbol } = require("./market");

function parseNasdaqMoney(value) {
  const number = Number(String(value || "").replace(/[$,\s]/g, ""));
  return Number.isFinite(number) ? number : null;
}

function parseNasdaqHistoricalDate(value) {
  const match = String(value || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

async function fetchNasdaqHistoricalPrices(symbol, fromDate, toDate, force = false) {
  if (!symbol || !fromDate || !toDate) return [];
  const safeSymbol = encodeURIComponent(usStockSymbol(symbol));
  const url = `https://api.nasdaq.com/api/quote/${safeSymbol}/historical?assetclass=stocks&fromdate=${fromDate}&todate=${toDate}&limit=9999`;
  try {
    const payload = await cachedNasdaqJson(url, force, DAY);
    return (payload?.data?.tradesTable?.rows || [])
      .map((row) => ({
        date: parseNasdaqHistoricalDate(row.date),
        close: parseNasdaqMoney(row.close)
      }))
      .filter((row) => row.date && Number.isFinite(row.close))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

module.exports = {
  parseNasdaqMoney,
  parseNasdaqHistoricalDate,
  fetchNasdaqHistoricalPrices
};
