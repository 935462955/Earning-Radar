const { SEC_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, eastmoneyDataUrl, fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { mapLimit } = require("../../core/async");
const { ashareDate } = require("../../core/date");
const { finiteOrNull } = require("../../core/number");
const { ashareSecucodeFromCode, fetchAshareQuotes } = require("../ashare/market");
const { pctFromEastmoney } = require("./asharePoints");

async function fetchAshareFinancialStatementRows(reportName, code, force = false) {
  return fetchEastmoneyPaged(
    reportName,
    {
      pageSize: "100",
      sortColumns: "REPORT_DATE",
      sortTypes: "-1",
      filter: `(SECURITY_CODE="${code}")`
    },
    force
  );
}

function eastmoneyHsf10StockCode(secucode) {
  const code = String(secucode || "").replace(/\D/g, "").slice(0, 6);
  if (!code) return "";
  if (String(secucode).endsWith(".SH")) return `SH${code}`;
  if (String(secucode).endsWith(".BJ")) return `BJ${code}`;
  return `SZ${code}`;
}

function eastmoneyNewFinanceAnalysisUrl(endpoint, params = {}) {
  const query = new URLSearchParams(params);
  return `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/${endpoint}?${query.toString()}`;
}

function chunkItems(items, size) {
  const output = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

async function fetchAshareHsf10StatementRows(code, endpoints, force = false) {
  const secucode = ashareSecucodeFromCode(code);
  const stockCode = eastmoneyHsf10StockCode(secucode);
  if (!stockCode) return [];
  for (const companyType of ["4", "3", "2", "1"]) {
    try {
      const dateUrl = eastmoneyNewFinanceAnalysisUrl(endpoints.date, {
        companyType,
        reportDateType: "0",
        code: stockCode
      });
      const datePayload = await cachedEastmoneyJson(dateUrl, force, SEC_TTL);
      const dates = [
        ...new Set((datePayload?.data || []).map((row) => ashareDate(row.REPORT_DATE)).filter(Boolean))
      ];
      if (!dates.length) continue;
      const chunks = chunkItems(dates, 5);
      const payloads = await mapLimit(chunks, 4, (dateChunk) => {
        const url = eastmoneyNewFinanceAnalysisUrl(endpoints.data, {
          companyType,
          reportDateType: "0",
          reportType: "1",
          dates: dateChunk.join(","),
          code: stockCode
        });
        return cachedEastmoneyJson(url, force, SEC_TTL);
      });
      const rows = payloads.flatMap((payload) => payload?.data || []);
      if (rows.length) return rows;
    } catch {
      continue;
    }
  }
  return [];
}

function fetchAshareHsf10BalanceRows(code, force = false) {
  return fetchAshareHsf10StatementRows(code, {
    date: "zcfzbDateAjaxNew",
    data: "zcfzbAjaxNew"
  }, force);
}

function fetchAshareHsf10IncomeRows(code, force = false) {
  return fetchAshareHsf10StatementRows(code, {
    date: "lrbDateAjaxNew",
    data: "lrbAjaxNew"
  }, force);
}

function fetchAshareHsf10CashFlowRows(code, force = false) {
  return fetchAshareHsf10StatementRows(code, {
    date: "xjllbDateAjaxNew",
    data: "xjllbAjaxNew"
  }, force);
}

async function fetchAshareMarketCapByReportDates(code, reportDates = [], force = false) {
  const dates = [...new Set(reportDates.map(ashareDate).filter(Boolean))];
  if (!code || !dates.length) return new Map();
  const rows = await mapLimit(dates, 4, async (date) => {
    const url = eastmoneyDataUrl("RPT_VALUEANALYSIS_DET", {
      pageSize: "1",
      sortColumns: "TRADE_DATE",
      sortTypes: "-1",
      columns: "SECURITY_CODE,TRADE_DATE,TOTAL_MARKET_CAP",
      filter: `(SECURITY_CODE="${code}")(TRADE_DATE<='${date}')`
    });
    const payload = await cachedEastmoneyJson(url, force, SEC_TTL);
    const item = payload?.result?.data?.[0] || {};
    return {
      date,
      tradeDate: ashareDate(item.TRADE_DATE),
      value: finiteOrNull(item.TOTAL_MARKET_CAP)
    };
  });
  const output = new Map();
  for (const row of rows) {
    if (row?.error || !row.date) continue;
    output.set(row.date, {
      value: row.value,
      tradeDate: row.tradeDate || ""
    });
  }
  return output;
}

function attachMarketCapByReportDate(points, marketCapMap) {
  return points.map((point) => {
    const marketCap = marketCapMap.get(point.date) || {};
    return {
      ...point,
      marketCap: marketCap.value ?? null,
      marketCapTradeDate: marketCap.tradeDate || ""
    };
  });
}

async function fetchAshareLatestMarketCap(code, force = false) {
  const quoteMap = await fetchAshareQuotes([code], force);
  const quote = quoteMap.get(code) || {};
  return {
    value: Number.isFinite(Number(quote.marketCap)) ? Number(quote.marketCap) : null,
    tradeDate: quote.tradeDate || "",
    source: "东方财富 RPT_VALUEANALYSIS_DET 最新交易日总市值"
  };
}

async function fetchAshareShareholderTrend(code, force = false) {
  const rows = await fetchEastmoneyPaged(
    "RPT_HOLDERNUM_DET",
    {
      pageSize: "200",
      sortColumns: "END_DATE",
      sortTypes: "-1",
      filter: `(SECURITY_CODE="${code}")`
    },
    force
  );
  const byDate = new Map();
  for (const row of rows) {
    const date = ashareDate(row.END_DATE);
    const shareholderCount = finiteOrNull(row.HOLDER_NUM);
    if (!date || shareholderCount == null) continue;
    const normalized = {
      date,
      periodLabel: date,
      shareholderCount,
      previousShareholderCount: finiteOrNull(row.PRE_HOLDER_NUM),
      shareholderCountChange: finiteOrNull(row.HOLDER_NUM_CHANGE),
      shareholderCountChangeRatio: pctFromEastmoney(row.HOLDER_NUM_RATIO),
      noticeDate: ashareDate(row.HOLD_NOTICE_DATE),
      avgMarketCapPerHolder: finiteOrNull(row.AVG_MARKET_CAP),
      avgHoldShares: finiteOrNull(row.AVG_HOLD_NUM),
      totalShares: finiteOrNull(row.TOTAL_A_SHARES),
      closePrice: finiteOrNull(row.CLOSE_PRICE),
      source: "东方财富 RPT_HOLDERNUM_DET"
    };
    const existing = byDate.get(date);
    if (!existing || String(normalized.noticeDate || "").localeCompare(String(existing.noticeDate || "")) > 0) {
      byDate.set(date, normalized);
    }
  }
  return [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

module.exports = {
  fetchAshareFinancialStatementRows,
  eastmoneyHsf10StockCode,
  eastmoneyNewFinanceAnalysisUrl,
  chunkItems,
  fetchAshareHsf10StatementRows,
  fetchAshareHsf10BalanceRows,
  fetchAshareHsf10IncomeRows,
  fetchAshareHsf10CashFlowRows,
  fetchAshareMarketCapByReportDates,
  attachMarketCapByReportDate,
  fetchAshareLatestMarketCap,
  fetchAshareShareholderTrend
};
