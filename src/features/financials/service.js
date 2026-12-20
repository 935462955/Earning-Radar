const { SEC_TTL } = require("../../config/serviceSettings");
const { cachedSecJson } = require("../../clients/sec");
const { readCache, writeCache } = require("../../core/cache");
const { toDateOnly } = require("../../core/date");
const { cikPad, normalizeTicker } = require("../../core/symbols");
const { loadTickerMap } = require("../universe");
const {
  fetchAshareFinancialStatementRows,
  fetchAshareHsf10BalanceRows,
  fetchAshareHsf10IncomeRows,
  fetchAshareHsf10CashFlowRows,
  fetchAshareMarketCapByReportDates,
  attachMarketCapByReportDate,
  fetchAshareLatestMarketCap,
  fetchAshareShareholderTrend
} = require("./ashareData");
const {
  mergeFinancialRows,
  normalizeAshareFinancialPoint,
  deriveAshareSingleQuarterPoints
} = require("./asharePoints");
const { FINANCIAL_METRICS } = require("./metrics");
const { buildFinancialLeaderValidation } = require("./leaderValidation");
const { buildFinancialMinesweeperPrecheck } = require("./minesweeper");
const {
  fetchAsharePerformanceForecasts,
  buildAshareForecastChartPoints
} = require("./ashareForecasts");
const {
  US_FINANCIAL_CONCEPTS,
  US_FLOW_KEYS,
  US_INSTANT_KEYS,
  inferUsFiscalYearEnd,
  pickUsAnnualFacts,
  pickUsQuarterlyFacts,
  fillDerivedUsLiabilities,
  deriveUsQuarterlyFlowFactsFromYtd,
  mergeDerivedQuarterlyFacts,
  deriveUsQ4FlowFacts,
  pickUsSharesOutstandingFacts,
  financialMarketDateRange,
  attachUsMarketCap,
  usLatestMarketCap,
  normalizeUsFinancialPoint,
  normalizeUsQuarterlyPoint,
  hasUsQuarterlyAnchor
} = require("./usFacts");
const { fetchNasdaqHistoricalPrices } = require("../us/prices");

function withLeaderValidation(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    leaderValidation: payload.leaderValidation || buildFinancialLeaderValidation(payload),
    minesweeperPrecheck: payload.minesweeperPrecheck || buildFinancialMinesweeperPrecheck(payload)
  };
}

async function getAshareFinancials(symbol, force = false) {
  const code = String(symbol || "").replace(/\D/g, "").slice(0, 6);
  if (!code) throw new Error("缺少 A股代码");
  const cacheName = `ashare-financials-v12-${code}.json`;
  if (!force) {
    const cached = await readCache(cacheName, SEC_TTL);
    if (cached) return { ...withLeaderValidation(cached), cache: "hit" };
  }

  const [incomeRows, cashRows, hsf10BalanceRows, hsf10IncomeRows, hsf10CashRows, balanceRows, shareholderTrend, performanceForecasts] = await Promise.all([
    fetchAshareFinancialStatementRows("RPT_DMSK_FN_INCOME", code, force),
    fetchAshareFinancialStatementRows("RPT_DMSK_FN_CASHFLOW", code, force),
    fetchAshareHsf10BalanceRows(code, force),
    fetchAshareHsf10IncomeRows(code, force),
    fetchAshareHsf10CashFlowRows(code, force),
    fetchAshareFinancialStatementRows("RPT_DMSK_FN_BALANCE", code, force),
    fetchAshareShareholderTrend(code, force),
    fetchAsharePerformanceForecasts(code, force)
  ]);
  const merged = mergeFinancialRows(incomeRows, cashRows, hsf10BalanceRows, hsf10IncomeRows, hsf10CashRows, balanceRows);
  const normalizedPoints = merged.map(normalizeAshareFinancialPoint).filter((point) => point.year);
  const marketCapMap = await fetchAshareMarketCapByReportDates(
    code,
    normalizedPoints.map((point) => point.date),
    force
  );
  const latestMarketCap = await fetchAshareLatestMarketCap(code, force);
  const points = attachMarketCapByReportDate(normalizedPoints, marketCapMap);
  const quarterly = deriveAshareSingleQuarterPoints(points);
  const forecastPoints = buildAshareForecastChartPoints(performanceForecasts, quarterly);
  const annual = points.filter((point) => String(point.date).endsWith("-12-31"));
  const sourceRow = incomeRows[0] || cashRows[0] || balanceRows[0] || {};
  const payload = {
    market: "cn",
    symbol: code,
    name: sourceRow.SECURITY_NAME_ABBR || code,
    generatedAt: new Date().toISOString(),
    source: "东方财富三大财务报表 + HSF10 明细资产负债表 + RPT_PUBLIC_OP_NEWPREDICT 业绩预告",
    currency: "CNY",
    unitDivisor: 100000000,
    unitLabel: "亿元",
    metrics: FINANCIAL_METRICS,
    accuracyNotes: [
      "A股利润表和现金流量表的季报原始值通常是年初至报告期末累计口径；页面展示的季度流量按同一年相邻报告期差额拆分，缺上一期时不强行估算。",
      "自由现金流按 经营现金流 - abs(购建固定资产、无形资产和其他长期资产支付的现金) 计算；现金余额使用资产负债表货币资金，表示公司期末留存现金水位，不机械累加季度现金流。",
      "资产负债表项目是报告期末时点余额，直接使用披露值；合同负债优先使用东方财富 HSF10 明细资产负债表 CONTRACT_LIAB 字段，缺失时退回预收款项 ADVANCE_RECEIVABLES；资产负债率直接使用东方财富结构化字段。",
      "市值使用东方财富 RPT_VALUEANALYSIS_DET 中报告期日或之前最近交易日的总市值，与财报报告期对齐展示；图表最右侧追加最新交易日市值。",
      "股东人数来自东方财富 RPT_HOLDERNUM_DET 的 HOLDER_NUM，按 END_DATE 展示披露点趋势；同一日期多条记录取公告日更新的一条。",
      "业绩预告通常是年初至报告期末累计区间；图表预告点按累计区间减去本年此前已披露单季实际值，换算为单季区间。归母、扣非和营收严格按预告字段分别使用。"
    ],
    annual: annual.length ? annual : points,
    quarterly,
    latestMarketCap,
    shareholderTrend,
    performanceForecasts: performanceForecasts.slice(-8),
    forecastPoints,
    recent: quarterly.slice(-16).reverse()
  };
  payload.leaderValidation = buildFinancialLeaderValidation(payload);
  payload.minesweeperPrecheck = buildFinancialMinesweeperPrecheck(payload);
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

async function getUsFinancials(symbol, force = false, options = {}) {
  const normalized = normalizeTicker(symbol || "");
  if (!normalized) throw new Error("缺少美股代码");
  const includeMarketCap = options.includeMarketCap !== false;
  const cacheName = `${includeMarketCap ? "us-financials-v17" : "us-financials-core-v14"}-${normalized}.json`;
  if (!force) {
    const cached = await readCache(cacheName, SEC_TTL);
    if (cached) return { ...withLeaderValidation(cached), cache: "hit" };
  }
  const tickerMap = await loadTickerMap(force);
  const company = tickerMap.get(normalized);
  if (!company?.cik) throw new Error(`未找到 ${normalized} 的 CIK`);
  const factsUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cikPad(company.cik)}.json`;
  const facts = await cachedSecJson(factsUrl, force, SEC_TTL);
  const fiscalYearEnd = inferUsFiscalYearEnd(facts);
  const maps = Object.fromEntries(
    Object.entries(US_FINANCIAL_CONCEPTS).map(([key, concepts]) => [
      key,
      pickUsAnnualFacts(facts, concepts)
    ])
  );
  const quarterlyMaps = Object.fromEntries(
    Object.entries(US_FINANCIAL_CONCEPTS).map(([key, concepts]) => [
      key,
      pickUsQuarterlyFacts(facts, concepts, {
        fiscalYearEnd,
        instant: US_INSTANT_KEYS.includes(key)
      })
    ])
  );
  const derivedLiabilityPoints =
    fillDerivedUsLiabilities(maps) + fillDerivedUsLiabilities(quarterlyMaps);
  for (const key of US_FLOW_KEYS) {
    mergeDerivedQuarterlyFacts(
      quarterlyMaps[key],
      deriveUsQuarterlyFlowFactsFromYtd(facts, US_FINANCIAL_CONCEPTS[key], "USD", { fiscalYearEnd })
    );
  }
  deriveUsQ4FlowFacts(maps, quarterlyMaps);
  const sharesFacts = includeMarketCap ? pickUsSharesOutstandingFacts(facts) : null;
  const years = [
    ...new Set(
      Object.values(maps).flatMap((map) => [...map.keys()])
    )
  ].sort((a, b) => a - b);
  const annualBase = years.map((year) => normalizeUsFinancialPoint(year, maps));
  const quarterKeys = [
    ...new Set(Object.values(quarterlyMaps).flatMap((map) => [...map.keys()]))
  ].sort((a, b) => {
    const ay = Number(a.slice(0, 4));
    const by = Number(b.slice(0, 4));
    if (ay !== by) return ay - by;
    return Number(a.slice(-1)) - Number(b.slice(-1));
  });
  const quarterlyBase = quarterKeys
    .map((key) => normalizeUsQuarterlyPoint(key, quarterlyMaps))
    .filter(hasUsQuarterlyAnchor);
  const priceRange = includeMarketCap ? financialMarketDateRange(quarterlyBase.length ? quarterlyBase : annualBase) : null;
  const today = toDateOnly(new Date());
  const prices = priceRange
    ? await fetchNasdaqHistoricalPrices(normalized, priceRange.from, today > priceRange.to ? today : priceRange.to, force)
    : [];
  const annual = includeMarketCap ? attachUsMarketCap(annualBase, sharesFacts, prices) : annualBase;
  const quarterly = includeMarketCap ? attachUsMarketCap(quarterlyBase, sharesFacts, prices) : quarterlyBase;
  const latestMarketCap = includeMarketCap ? usLatestMarketCap(normalized, sharesFacts, prices) : null;
  const payload = {
    market: "us",
    symbol: normalized,
    name: company.name || facts.entityName || normalized,
    generatedAt: new Date().toISOString(),
    source: "SEC companyfacts XBRL 年度事实与公司财年季度事实",
    currency: "USD",
    fiscalYearEnd: fiscalYearEnd.key,
    unitDivisor: 1000000000,
    unitLabel: "十亿美元",
    metrics: FINANCIAL_METRICS,
    accuracyNotes: [
      `美股季度数据按公司财年口径展示；系统从 SEC 年报事实推断财年末为 ${fiscalYearEnd.key}，再按事实结束日归入对应财年季度。`,
      "若 Q4 流量指标没有单独季度事实，但同一 us-gaap 概念存在全年 FY 与 Q1-Q3，则按 FY - Q1 - Q2 - Q3 派生 Q4。",
      "经营现金流等现金流量表指标常以年初至报告期末累计口径披露；若缺少单季 frame，则按 Q1、H1-Q1、9M-H1、FY-9M 拆分为单季现金流。",
      "利润表费用、投资与筹资现金流以及资产负债表明细优先使用 SEC us-gaap 标准概念；不存在可靠标准概念时保持缺失，不使用含义相近但口径不同的科目硬凑。",
      "其他收入（费用）净额使用 SEC NonoperatingIncomeExpense 合计字段；OtherNonoperatingIncomeExpense 仅是其中的 Other 明细，不替代合计。",
      "自由现金流按 经营现金流 - abs(资本开支) 计算；资本开支优先使用 SEC PaymentsToAcquirePropertyPlantAndEquipment 等购建长期资产现金流事实；现金余额使用现金及现金等价物期末余额，不机械累加季度现金流。",
      ...(derivedLiabilityPoints
        ? ["若 SEC 没有直接披露 Liabilities，但披露了流动负债/非流动负债或资产/权益，系统会保守派生总负债和资产负债率。"]
        : []),
      "年度数据来自 10-K/20-F/40-F 年度事实，季度图表和年度表分开保留口径。",
      "美股 SEC companyfacts 没有稳定的季度股东人数结构化字段，股东人数趋势暂不做猜算。",
      ...(includeMarketCap
        ? ["历史市值按报告期末或之前最近 Nasdaq 交易日收盘价乘以 SEC 披露股本估算；图表最右侧追加最新交易日市值；价格或股本缺失时不补值。"]
        : [])
    ],
    annual,
    quarterly,
    latestMarketCap,
    shareholderTrend: [],
    recent: (quarterly.length ? quarterly : annual).slice(-16).reverse()
  };
  payload.leaderValidation = buildFinancialLeaderValidation(payload);
  payload.minesweeperPrecheck = buildFinancialMinesweeperPrecheck(payload);
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

async function getFinancials(market, symbol, force = false) {
  return market === "cn" ? getAshareFinancials(symbol, force) : getUsFinancials(symbol, force);
}

module.exports = {
  getAshareFinancials,
  getUsFinancials,
  getFinancials
};
