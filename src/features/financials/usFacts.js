const { toDateOnly, parseDate, addDays } = require("../../core/date");
const { fiscalPeriodLabel, freeCashFlowFrom } = require("./metrics");
const selection = require("./usFactSelection");
const {
  US_FINANCIAL_CONCEPTS,
  US_Q4_DERIVED_FLOW_KEYS,
  unitFactsForAnyNamespace
} = selection;

const US_STATEMENT_COVERAGE_KEYS = {
  income: [
    "revenue", "operatingCost", "grossProfit", "researchExpense", "salesExpense",
    "managementExpense", "sellingGeneralAdministrativeExpense", "financeExpense",
    "interestIncome", "investmentIncome", "otherIncomeExpenseNet", "nonOperatingIncome", "assetImpairmentIncome", "totalProfit",
    "incomeTaxExpense", "operatingProfit", "netIncome"
  ],
  balance: [
    "cash", "accountsReceivable", "prepayments", "inventory", "fixedAssets",
    "rightOfUseAssets", "intangibleAssets", "goodwill", "deferredTaxAssets",
    "shortTermLoans", "currentPortionNoncurrentLiabilities", "longTermDebt",
    "accountsPayable", "contractLiabilities", "leaseLiabilities"
  ],
  cashflow: [
    "operatingCashFlow", "investingCashFlow", "financingCashFlow", "capex",
    "investmentWithdrawals", "assetDisposalCashReceived", "investmentsPaid",
    "subsidiaryAcquisitionCashPaid", "capitalContributionsReceived", "loansReceived",
    "debtRepaid", "dividendsInterestPaid", "exchangeRateEffect", "netIncreaseInCash"
  ]
};

function finiteStatementValue(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function buildUsStatementValues(value) {
  const output = Object.fromEntries(
    Object.keys(US_FINANCIAL_CONCEPTS).map((key) => [key, finiteStatementValue(value(key))])
  );
  if (output.grossProfit == null && output.revenue != null && output.operatingCost != null) {
    output.grossProfit = output.revenue - Math.abs(output.operatingCost);
  }
  if (output.operatingCost == null && output.revenue != null && output.grossProfit != null) {
    output.operatingCost = output.revenue - output.grossProfit;
  }
  if (output.assetImpairmentIncome != null) output.assetImpairmentIncome = -Math.abs(output.assetImpairmentIncome);
  if (output.creditImpairmentIncome != null) output.creditImpairmentIncome = -Math.abs(output.creditImpairmentIncome);
  const sumAvailable = (...items) => {
    const available = items.filter((item) => item != null);
    return available.length ? available.reduce((sum, item) => sum + Number(item), 0) : null;
  };
  const operatingLeaseLiabilities = output.operatingLeaseLiabilities ?? sumAvailable(
    output.operatingLeaseLiabilityCurrent,
    output.operatingLeaseLiabilityNoncurrent
  );
  const financeLeaseLiabilities = output.financeLeaseLiabilities ?? sumAvailable(
    output.financeLeaseLiabilityCurrent,
    output.financeLeaseLiabilityNoncurrent
  );
  output.leaseLiabilities = sumAvailable(operatingLeaseLiabilities, financeLeaseLiabilities);
  output.netProfit = output.netIncome;
  output.freeCashFlow = freeCashFlowFrom(output.operatingCashFlow, output.capex);
  output.endingCash = output.cash;
  output.debtAssetRatio = output.totalAssets && output.totalLiabilities
    ? output.totalLiabilities / output.totalAssets
    : null;
  output.currentRatio = output.currentAssets && output.currentLiabilities
    ? output.currentAssets / output.currentLiabilities
    : null;
  output.statementCoverage = Object.fromEntries(
    Object.entries(US_STATEMENT_COVERAGE_KEYS).map(([statement, keys]) => {
      const availableKeys = keys.filter((key) => output[key] != null);
      return [statement, {
        available: availableKeys.length,
        total: keys.length,
        ratio: availableKeys.length / keys.length,
        missing: keys.filter((key) => output[key] == null)
      }];
    })
  );
  return output;
}

function hasUsQuarterlyAnchor(point) {
  return [point?.revenue, point?.netIncome, point?.operatingProfit, point?.operatingCashFlow]
    .some((value) => value != null && Number.isFinite(Number(value)));
}

function pickUsSharesOutstandingFacts(facts) {
  const rows = [
    ...unitFactsForAnyNamespace(facts, "dei", "EntityCommonStockSharesOutstanding", "shares"),
    ...unitFactsForAnyNamespace(facts, "us-gaap", "CommonStockSharesOutstanding", "shares")
  ]
    .filter((fact) => Number.isFinite(Number(fact.val)) && fact.end)
    .filter((fact) => ["10-Q", "10-K", "20-F", "40-F", "6-K"].includes(fact.form || ""))
    .sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")));
  const byFrame = new Map();
  const framePattern = /^CY(\d{4})Q([1-4])I$/;
  for (const fact of rows) {
    const match = framePattern.exec(fact.frame || "");
    if (!match) continue;
    const key = `${match[1]}Q${match[2]}`;
    if (!byFrame.has(key)) {
      byFrame.set(key, {
        periodLabel: key,
        date: fact.end,
        value: Number(fact.val),
        filed: fact.filed || "",
        form: fact.form || ""
      });
    }
  }
  const byDate = rows
    .map((fact) => ({
      date: fact.end,
      value: Number(fact.val),
      filed: fact.filed || "",
      form: fact.form || ""
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { byFrame, byDate };
}

function lastPointOnOrBefore(rows, date, valueKey = "value") {
  if (!date) return null;
  let match = null;
  for (const row of rows || []) {
    if (row.date > date) break;
    if (Number.isFinite(Number(row[valueKey]))) match = row;
  }
  return match;
}

function financialMarketDateRange(points = []) {
  const dates = points.map((point) => parseDate(point.date)).filter(Boolean);
  if (!dates.length) return null;
  const min = new Date(Math.min(...dates.map((date) => date.getTime())));
  const max = new Date(Math.max(...dates.map((date) => date.getTime())));
  return {
    from: toDateOnly(addDays(min, -10)),
    to: toDateOnly(addDays(max, 5))
  };
}

function attachUsMarketCap(points, sharesFacts, prices) {
  return points.map((point) => {
    const price = lastPointOnOrBefore(prices, point.date, "close");
    const shares =
      sharesFacts.byFrame.get(point.periodLabel) ||
      lastPointOnOrBefore(sharesFacts.byDate, point.date, "value");
    const marketCap =
      Number.isFinite(Number(price?.close)) && Number.isFinite(Number(shares?.value))
        ? Number(price.close) * Number(shares.value)
        : null;
    return {
      ...point,
      marketCap,
      marketCapTradeDate: price?.date || "",
      sharePrice: price?.close ?? null,
      sharesOutstanding: shares?.value ?? null,
      sharesOutstandingDate: shares?.date || ""
    };
  });
}

function usLatestMarketCap(symbol, sharesFacts, prices) {
  const latestPrice = [...(prices || [])]
    .filter((row) => Number.isFinite(Number(row.close)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const latestShares = [...(sharesFacts?.byDate || [])]
    .filter((row) => Number.isFinite(Number(row.value)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const value =
    Number.isFinite(Number(latestPrice?.close)) && Number.isFinite(Number(latestShares?.value))
      ? Number(latestPrice.close) * Number(latestShares.value)
      : null;
  return {
    value,
    tradeDate: latestPrice?.date || "",
    sharePrice: latestPrice?.close ?? null,
    sharesOutstanding: latestShares?.value ?? null,
    sharesOutstandingDate: latestShares?.date || "",
    source: "Nasdaq 最新历史收盘价 × SEC 最新披露股本",
    symbol
  };
}

function normalizeUsFinancialPoint(year, maps) {
  const value = (key) => maps[key]?.get(year)?.value ?? null;
  const values = buildUsStatementValues(value);
  return {
    year,
    date: maps.revenue?.get(year)?.date || maps.netIncome?.get(year)?.date || `${year}-12-31`,
    ...values
  };
}

function normalizeUsQuarterlyPoint(periodKey, maps) {
  const value = (key) => maps[key]?.get(periodKey)?.value ?? null;
  const derivedMetrics = Object.fromEntries(
    US_Q4_DERIVED_FLOW_KEYS
      .map((key) => [key, maps[key]?.get(periodKey)])
      .filter(([, point]) => point?.derived)
      .map(([key, point]) => [key, point.derivation || "derived"])
  );
  const revenuePoint = maps.revenue?.get(periodKey);
  const netIncomePoint = maps.netIncome?.get(periodKey);
  const source = revenuePoint || netIncomePoint || maps.totalAssets?.get(periodKey) || {};
  const year = source.year || Number(periodKey.slice(0, 4));
  const quarter = source.quarter || Number(periodKey.slice(-1));
  const values = buildUsStatementValues(value);
  return {
    year,
    quarter,
    periodLabel: fiscalPeriodLabel(year, quarter),
    date: source.date || "",
    ...values,
    derivedMetrics,
    sourcePeriodType: Object.keys(derivedMetrics).length ? "derived-flow" : "reported-quarter-frame",
    derivation: Object.keys(derivedMetrics).length
      ? "Flow metrics derived from cumulative YTD/FY facts when explicit quarterly frames are unavailable; non-flow metrics use explicit instant facts when available"
      : "SEC companyfacts explicit quarterly frame"
  };
}

module.exports = {
  ...selection,
  US_STATEMENT_COVERAGE_KEYS,
  buildUsStatementValues,
  hasUsQuarterlyAnchor,
  pickUsSharesOutstandingFacts,
  lastPointOnOrBefore,
  financialMarketDateRange,
  attachUsMarketCap,
  usLatestMarketCap,
  normalizeUsFinancialPoint,
  normalizeUsQuarterlyPoint
};
