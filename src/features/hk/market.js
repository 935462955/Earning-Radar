const { PROFILE_TTL } = require("../../config/serviceSettings");
const {
  cachedEastmoneyJson,
  eastmoneySecuritiesUrl
} = require("../../clients/eastmoney");

function hkCode(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits ? digits.slice(-5).padStart(5, "0") : "";
}

function isPrimaryHkEquity(code) {
  const normalized = hkCode(code);
  return Boolean(normalized) && Number(normalized) > 0 && Number(normalized) < 10000;
}

function hkStockUrl(code) {
  return `https://quote.eastmoney.com/hk/${hkCode(code)}.html`;
}

function hkF10Url(code) {
  return `https://emweb.securities.eastmoney.com/PC_HKF10/FinancialAnalysis/index?type=web&code=${hkCode(code)}`;
}

function hkMarketCapDisplay(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? `HK$${Math.round(amount).toLocaleString("en-US")}` : "";
}

function hkQuoteSecid(code) {
  const normalized = hkCode(code);
  return normalized ? `116.${normalized}` : "";
}

async function fetchHkQuotes(force = false) {
  const baseParams = {
    pz: "100",
    po: "1",
    np: "1",
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    fltt: "2",
    invt: "2",
    fid: "f20",
    fs: "m:128 t:3",
    fields: "f2,f3,f6,f9,f12,f14,f20,f23"
  };
  const pages = await Promise.all([1, 2, 3, 4].map((pageNumber) => {
    const query = new URLSearchParams({ ...baseParams, pn: String(pageNumber) });
    return cachedEastmoneyJson(`https://72.push2.eastmoney.com/api/qt/clist/get?${query.toString()}`, force, PROFILE_TTL);
  }));
  return pages.flatMap((payload) => payload?.data?.diff || [])
    .map((item) => ({
      symbol: hkCode(item.f12),
      name: item.f14 || hkCode(item.f12),
      price: Number(item.f2) || null,
      changePct: Number(item.f3) || null,
      turnover: Number(item.f6) || null,
      pe: Number(item.f9) || null,
      marketCap: Number(item.f20) || null,
      pb: Number(item.f23) || null
    }))
    .filter((item) => isPrimaryHkEquity(item.symbol))
    .sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0));
}

async function fetchHkMainIndicators(symbol, force = false) {
  const code = hkCode(symbol);
  const url = eastmoneySecuritiesUrl("RPT_HKF10_FN_MAININDICATOR", {
    columns: "HKF10_FN_MAININDICATOR",
    pageSize: "9",
    sortTypes: "-1",
    sortColumns: "STD_REPORT_DATE",
    filter: `(SECUCODE="${code}.HK")`
  });
  const payload = await cachedEastmoneyJson(url, force, PROFILE_TTL);
  return payload?.result?.data || [];
}

module.exports = {
  hkCode,
  isPrimaryHkEquity,
  hkStockUrl,
  hkF10Url,
  hkMarketCapDisplay,
  hkQuoteSecid,
  fetchHkQuotes,
  fetchHkMainIndicators
};
