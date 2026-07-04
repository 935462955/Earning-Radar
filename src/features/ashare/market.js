const { SEC_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, eastmoneyDataUrl, fetchEastmoneyPaged } = require("../../clients/eastmoney");

function ashareDate(value) {
  return String(value || "").slice(0, 10);
}

function ashareSecucodeFromCode(symbol) {
  const code = String(symbol || "").replace(/\D/g, "").slice(0, 6);
  if (!code) return "";
  if (code.startsWith("6")) return `${code}.SH`;
  if (code.startsWith("8") || code.startsWith("9") || code.startsWith("4")) return `${code}.BJ`;
  return `${code}.SZ`;
}

function ashareMarketPrefix(secucode) {
  if (String(secucode).endsWith(".SH")) return "SH";
  if (String(secucode).endsWith(".BJ")) return "BJ";
  return "SZ";
}

function ashareQuoteSecid(secucode) {
  const code = String(secucode || "").slice(0, 6);
  if (String(secucode).endsWith(".SH")) return `1.${code}`;
  return `0.${code}`;
}

function ashareStockUrl(secucode) {
  const code = String(secucode || "").slice(0, 6);
  const prefix = ashareMarketPrefix(secucode).toLowerCase();
  return `https://quote.eastmoney.com/${prefix}${code}.html`;
}

function ashareReportUrl(secucode) {
  const code = String(secucode || "").slice(0, 6);
  return `https://emweb.securities.eastmoney.com/PC_HSF10/FinanceAnalysis/Index?type=web&code=${ashareMarketPrefix(
    secucode
  )}${code}`;
}

function ashareReportPdfUrl(artCode) {
  return `https://pdf.dfcfw.com/pdf/H2_${encodeURIComponent(artCode)}_1.pdf`;
}

function ashareNoticePageUrl(artCode) {
  return `https://np-info.eastmoney.com/wap/notice/?infocode=${encodeURIComponent(artCode)}`;
}

function ashareMarketCapDisplay(value) {
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return "";
  return `¥${Math.round(Number(value)).toLocaleString("en-US")}`;
}

async function fetchAshareQuotes(secucodes, force = false) {
  const wanted = new Set(secucodes.map((item) => String(item || "").slice(0, 6)).filter(Boolean));
  try {
    const latestUrl = eastmoneyDataUrl("RPT_VALUEANALYSIS_DET", {
      pageNumber: "1",
      pageSize: "1",
      sortColumns: "TRADE_DATE",
      sortTypes: "-1",
      columns: "SECURITY_CODE,TRADE_DATE"
    });
    const latest = await cachedEastmoneyJson(latestUrl, force, SEC_TTL);
    const tradeDate = ashareDate(latest?.result?.data?.[0]?.TRADE_DATE);
    if (!tradeDate) return new Map();
    const rows = await fetchEastmoneyPaged(
      "RPT_VALUEANALYSIS_DET",
      {
        pageSize: "500",
        sortColumns: "SECURITY_CODE",
        sortTypes: "1",
        columns:
          "SECURITY_CODE,SECUCODE,SECURITY_NAME_ABBR,TOTAL_MARKET_CAP,NOTLIMITED_MARKETCAP_A,BOARD_NAME,TRADE_DATE",
        filter: `(TRADE_DATE='${tradeDate}')`
      },
      force
    );
    const output = new Map();
    for (const item of rows) {
      const code = String(item.SECURITY_CODE || "").slice(0, 6);
      if (wanted.size && !wanted.has(code)) continue;
      output.set(code, {
        symbol: code,
        secucode: item.SECUCODE || "",
        name: item.SECURITY_NAME_ABBR || code,
        marketCap: Number(item.TOTAL_MARKET_CAP) || null,
        floatMarketCap: Number(item.NOTLIMITED_MARKETCAP_A) || null,
        industry: item.BOARD_NAME || "",
        tradeDate
      });
    }
    return output;
  } catch {
    return new Map();
  }
}

module.exports = {
  ashareSecucodeFromCode,
  ashareMarketPrefix,
  ashareQuoteSecid,
  ashareStockUrl,
  ashareReportUrl,
  ashareReportPdfUrl,
  ashareNoticePageUrl,
  ashareMarketCapDisplay,
  fetchAshareQuotes
};
