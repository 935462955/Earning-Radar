const { SEC_TTL, PROFILE_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson } = require("../../clients/eastmoney");
const { toDateOnly, addDays, ashareDate } = require("../../core/date");
const { finiteOrNull } = require("../../core/number");
const { ashareMarketPrefix, ashareSecucodeFromCode } = require("../ashare/market");
const { ashareMoney } = require("../ashare/format");
const { parseEastmoneyKlineRow } = require("../ashare/prices");
const { compactAnalysisText } = require("./context");

function pctDisplay(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `${number.toFixed(digits)}%`;
}

function eastmoneyF10Code(secucode) {
  const code = String(secucode || "").slice(0, 6);
  return `${ashareMarketPrefix(secucode)}${code}`;
}

function eastmoneyF10Url(section, secucode) {
  const query = new URLSearchParams({ code: eastmoneyF10Code(secucode) });
  return `https://emweb.securities.eastmoney.com/PC_HSF10/${section}/PageAjax?${query.toString()}`;
}

async function fetchEastmoneyF10Section(section, secucode, force = false) {
  return cachedEastmoneyJson(eastmoneyF10Url(section, secucode), force, PROFILE_TTL);
}

function normalizeEastmoneyBoardCode(boardCode) {
  const raw = String(boardCode || "").trim().toUpperCase();
  if (!raw) return "";
  if (raw.startsWith("BK")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return `BK${digits.padStart(4, "0")}`;
}

function eastmoneyBoardSecid(boardCode) {
  const normalized = normalizeEastmoneyBoardCode(boardCode);
  return normalized ? `90.${normalized}` : "";
}

function klineChange(rows = [], lookback) {
  const valid = rows.filter((row) => Number.isFinite(Number(row.close)));
  if (valid.length < 2) return null;
  const last = valid[valid.length - 1];
  const first = lookback ? valid[Math.max(0, valid.length - lookback)] : valid[0];
  if (!Number.isFinite(first?.close) || Math.abs(first.close) < 1) return null;
  return (last.close - first.close) / Math.abs(first.close);
}

async function fetchEastmoneyBoardMarket(boardCode, force = false) {
  const normalized = normalizeEastmoneyBoardCode(boardCode);
  const secid = eastmoneyBoardSecid(normalized);
  if (!secid) return null;
  const quoteParams = new URLSearchParams({
    ut: "bd1d9ddb04089700cf9c27f6f7426281",
    fltt: "2",
    invt: "2",
    secid,
    fields: "f43,f44,f45,f46,f47,f48,f50,f57,f58,f60,f107,f116,f117,f152,f162,f168,f169,f170"
  });
  const end = toDateOnly(new Date()).replace(/-/g, "");
  const begin = toDateOnly(addDays(new Date(), -365)).replace(/-/g, "");
  const klineParams = new URLSearchParams({
    secid,
    fields1: "f1,f2,f3,f4,f5,f6",
    fields2: "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    klt: "101",
    fqt: "1",
    beg: begin,
    end,
    lmt: "260"
  });
  const [quotePayload, klinePayload] = await Promise.all([
    cachedEastmoneyJson(`https://push2.eastmoney.com/api/qt/stock/get?${quoteParams.toString()}`, force, SEC_TTL),
    cachedEastmoneyJson(`https://push2his.eastmoney.com/api/qt/stock/kline/get?${klineParams.toString()}`, force, SEC_TTL)
  ]);
  const quote = quotePayload?.data || {};
  const klines = (klinePayload?.data?.klines || []).map(parseEastmoneyKlineRow).filter((row) => row.date);
  return {
    boardCode: normalized,
    boardName: quote.f58 || klinePayload?.data?.name || "",
    source: "东方财富板块行情 push2/push2his",
    updatedAt: quote.f124 ? new Date(Number(quote.f124) * 1000).toISOString() : "",
    latest: {
      close: finiteOrNull(quote.f43),
      previousClose: finiteOrNull(quote.f60),
      change: finiteOrNull(quote.f169),
      changePct: finiteOrNull(quote.f170),
      high: finiteOrNull(quote.f44),
      low: finiteOrNull(quote.f45),
      open: finiteOrNull(quote.f46),
      amount: finiteOrNull(quote.f48),
      totalMarketCap: finiteOrNull(quote.f116),
      floatMarketCap: finiteOrNull(quote.f117),
      pe: finiteOrNull(quote.f162),
      turnoverPct: finiteOrNull(quote.f168)
    },
    trend: {
      samples: klines.length,
      firstDate: klines[0]?.date || "",
      lastDate: klines[klines.length - 1]?.date || "",
      change20d: klineChange(klines, 20),
      change60d: klineChange(klines, 60),
      change1y: klineChange(klines, 0)
    },
    recentKlines: klines.slice(-20)
  };
}

function latestAshareBusinessSegments(rows = []) {
  const sortedDates = [...new Set(rows.map((row) => ashareDate(row.REPORT_DATE)).filter(Boolean))].sort();
  const latestDate = sortedDates[sortedDates.length - 1] || "";
  const latestRows = rows
    .filter((row) => ashareDate(row.REPORT_DATE) === latestDate)
    .sort((a, b) => Number(b.MAIN_BUSINESS_INCOME || 0) - Number(a.MAIN_BUSINESS_INCOME || 0));
  return {
    reportDate: latestDate,
    segments: latestRows.slice(0, 8).map((row) => ({
      item: row.ITEM_NAME || "",
      income: finiteOrNull(row.MAIN_BUSINESS_INCOME),
      incomeDisplay: ashareMoney(row.MAIN_BUSINESS_INCOME),
      incomeRatio: finiteOrNull(row.MBI_RATIO),
      grossProfit: finiteOrNull(row.MAIN_BUSINESS_RPOFIT),
      grossMargin: finiteOrNull(row.GROSS_RPOFIT_RATIO),
      rank: finiteOrNull(row.RANK)
    }))
  };
}

function summarizeAsharePeerGrowth(rows = []) {
  return rows.slice(0, 8).map((row) => ({
    symbol: row.CORRE_SECURITY_CODE || "",
    name: row.CORRE_SECURITY_NAME || "",
    revenueGrowthPct: finiteOrNull(row.YYSRTB),
    netIncomeGrowthPct: finiteOrNull(row.JLRTB),
    ttmRevenueGrowthPct: finiteOrNull(row.YYSRTTM),
    ttmNetIncomeGrowthPct: finiteOrNull(row.JLRTTM),
    rank: finiteOrNull(row.PAIMING),
    reportDate: ashareDate(row.REPORT_DATE)
  }));
}

function summarizeAsharePeerValuation(rows = []) {
  return rows.slice(0, 8).map((row) => ({
    symbol: row.CORRE_SECURITY_CODE || "",
    name: row.CORRE_SECURITY_NAME || "",
    peTtm: finiteOrNull(row.PE_TTM),
    psTtm: finiteOrNull(row.PS_TTM),
    pbMrq: finiteOrNull(row.PB_MRQ),
    pcfTtm: finiteOrNull(row.PCF_TTM)
  }));
}

function summarizeAsharePeerQuality(rows = []) {
  return rows.slice(0, 8).map((row) => ({
    symbol: row.CORRE_SECURITY_CODE || "",
    name: row.CORRE_SECURITY_NAME || "",
    roeAvg: finiteOrNull(row.ROE_AVG),
    netMarginAvg: finiteOrNull(row.XSJLL_AVG),
    assetTurnoverAvg: finiteOrNull(row.TOAZZL_AVG),
    equityMultiplierAvg: finiteOrNull(row.QYCS_AVG)
  }));
}

function boardTrendSummary(boardMarket) {
  if (!boardMarket) return "";
  const trend = boardMarket.trend || {};
  const latest = boardMarket.latest || {};
  return [
    boardMarket.boardName ? `${boardMarket.boardName}板块` : boardMarket.boardCode,
    Number.isFinite(Number(latest.changePct)) ? `最新涨跌幅 ${pctDisplay(latest.changePct)}` : "",
    Number.isFinite(Number(trend.change20d)) ? `近20日 ${pctDisplay(trend.change20d * 100)}` : "",
    Number.isFinite(Number(trend.change60d)) ? `近60日 ${pctDisplay(trend.change60d * 100)}` : "",
    Number.isFinite(Number(trend.change1y)) ? `近一年 ${pctDisplay(trend.change1y * 100)}` : ""
  ].filter(Boolean).join("，");
}

async function fetchAshareIndustryStructuredContext(financials, profile = {}, force = false) {
  if (financials.market !== "cn") return null;
  const secucode = ashareSecucodeFromCode(financials.symbol);
  if (!secucode) return null;
  const [core, business, industry] = await Promise.all([
    fetchEastmoneyF10Section("CoreConception", secucode, force),
    fetchEastmoneyF10Section("BusinessAnalysis", secucode, force),
    fetchEastmoneyF10Section("IndustryAnalysis", secucode, force)
  ]);
  const boards = (core?.ssbk || [])
    .sort((a, b) => Number(a.BOARD_RANK || 99) - Number(b.BOARD_RANK || 99))
    .slice(0, 8)
    .map((row) => ({
      code: normalizeEastmoneyBoardCode(row.BOARD_CODE),
      name: row.BOARD_NAME || "",
      rank: finiteOrNull(row.BOARD_RANK),
      precise: row.IS_PRECISE === "1"
    }));
  const primaryBoard = boards.find((board) => board.code) || null;
  const boardMarket = primaryBoard ? await fetchEastmoneyBoardMarket(primaryBoard.code, force) : null;
  const businessSegments = latestAshareBusinessSegments(business?.zygcfx || []);
  const themes = (core?.hxtc || []).slice(0, 10).map((row) => ({
    keyword: row.KEYWORD || "",
    point: row.MAINPOINT || "",
    content: compactAnalysisText(row.MAINPOINT_CONTENT || "", 260),
    className: row.KEY_CLASSIF || ""
  }));
  const companyScale = (industry?.gsgm || [])[0] || {};
  const boardNames = boards.map((board) => board.name).filter(Boolean);
  const segmentNames = businessSegments.segments.map((item) => item.item).filter(Boolean).slice(0, 5);
  return {
    status: "ok",
    source: "东方财富 F10 + 东方财富板块行情",
    generatedAt: new Date().toISOString(),
    key: `eastmoney:${secucode}`,
    sector: profile.sector || "",
    industry: profile.industry || "",
    cycleStage: `${boardTrendSummary(boardMarket) || "已接入东方财富板块行情，但板块趋势数据不足"}。这代表二级市场和同行表现线索，仍需结合商品价格、库存、订单和公司财报验证真实景气。`,
    ceiling: `公司关联板块/题材包括 ${boardNames.slice(0, 6).join("、") || "未获取"}；主营构成包括 ${segmentNames.join("、") || "未获取"}。行业天花板仍需结合细分产品价格、供需、产能和成本曲线判断。`,
    demandDrivers: [
      ...themes.map((item) => item.keyword || item.point).filter(Boolean).slice(0, 5),
      ...segmentNames.slice(0, 3)
    ],
    supplyConstraints: themes
      .filter((item) => /产能|资源|矿|库存|供给|供应|成本|稀缺|技术|认证/.test(`${item.keyword}${item.point}${item.content}`))
      .map((item) => item.content || item.point || item.keyword)
      .slice(0, 5),
    risks: [
      ...themes
        .filter((item) => /风险|竞争|价格|周期|波动|库存|产能|政策|环保|成本/.test(`${item.keyword}${item.point}${item.content}`))
        .map((item) => item.content || item.point || item.keyword)
        .slice(0, 5),
      "东方财富 F10 不含完整商品价格、库存、开工率和订单数据；资源/周期行业仍需接 SHFE/LME/SMM/海关/统计局等原始数据。"
    ],
    eastmoneyF10: {
      secucode,
      boards,
      themes,
      businessScope: compactAnalysisText(business?.zyfw?.[0]?.BUSINESS_SCOPE || "", 420),
      businessReview: compactAnalysisText(business?.jyps?.[0]?.BUSINESS_REVIEW || "", 520),
      businessSegments,
      peerGrowth: summarizeAsharePeerGrowth(industry?.czxbj || []),
      peerValuation: summarizeAsharePeerValuation(industry?.gzbj || []),
      peerQuality: summarizeAsharePeerQuality(industry?.dbfxbj || []),
      companyScale: {
        peerName: companyScale.CORRE_SECURITY_NAME || "",
        totalCapRank: finiteOrNull(companyScale.TOTAL_CAP_RANK),
        revenueRank: finiteOrNull(companyScale.TOTAL_OPERATEINCOME_RANK),
        netProfitRank: finiteOrNull(companyScale.NETPROFIT_RANK),
        reportType: companyScale.REPORT_TYPE || ""
      }
    },
    boardMarket,
    notes: [
      "东方财富 F10 和板块行情可用于行业/同行/题材基础上下文，不等同于实时行业供需数据库。",
      "资源、化工、半导体等强周期行业仍需补充商品价格、库存、开工率、订单和产能数据。"
    ]
  };
}

module.exports = {
  pctDisplay,
  eastmoneyF10Code,
  eastmoneyF10Url,
  fetchEastmoneyF10Section,
  normalizeEastmoneyBoardCode,
  eastmoneyBoardSecid,
  klineChange,
  fetchEastmoneyBoardMarket,
  latestAshareBusinessSegments,
  summarizeAsharePeerGrowth,
  summarizeAsharePeerValuation,
  summarizeAsharePeerQuality,
  boardTrendSummary,
  fetchAshareIndustryStructuredContext
};
