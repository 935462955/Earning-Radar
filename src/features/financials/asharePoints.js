const { ashareDate } = require("../../core/date");
const { finiteOrNull, firstFiniteOrNull } = require("../../core/number");
const { fiscalPeriodLabel, freeCashFlowFrom } = require("./metrics");

const ASHARE_CUMULATIVE_FLOW_KEYS = [
  "revenue",
  "netIncome",
  "deductedNetIncome",
  "operatingProfit",
  "operatingCashFlow",
  "investingCashFlow",
  "financingCashFlow",
  "capex"
];

function yearFromReportDate(value) {
  const date = ashareDate(value);
  return date ? Number(date.slice(0, 4)) : null;
}

function quarterFromReportDate(value) {
  const date = ashareDate(value);
  const month = Number(date.slice(5, 7));
  if (month === 3) return 1;
  if (month === 6) return 2;
  if (month === 9) return 3;
  if (month === 12) return 4;
  return null;
}

function pctFromEastmoney(value) {
  const number = finiteOrNull(value);
  return number == null ? null : number / 100;
}

function mergeFinancialRows(...rowSets) {
  const byDate = new Map();
  for (const rows of rowSets) {
    for (const row of rows || []) {
      const reportDate = ashareDate(row.REPORT_DATE || row.REPORTDATE);
      if (!reportDate) continue;
      byDate.set(reportDate, { ...(byDate.get(reportDate) || {}), ...row, reportDate });
    }
  }
  return [...byDate.values()].sort((a, b) => String(a.reportDate).localeCompare(String(b.reportDate)));
}

function normalizeAshareFinancialPoint(row) {
  const year = yearFromReportDate(row.reportDate);
  const quarter = quarterFromReportDate(row.reportDate);
  const operatingCashFlow = finiteOrNull(row.NETCASH_OPERATE);
  const capex = finiteOrNull(row.CONSTRUCT_LONG_ASSET);
  return {
    date: row.reportDate,
    year,
    quarter,
    periodLabel: fiscalPeriodLabel(year, quarter),
    reportType: row.DATE_TYPE_CODE || "",
    revenue: finiteOrNull(row.TOTAL_OPERATE_INCOME),
    netIncome: finiteOrNull(row.PARENT_NETPROFIT),
    deductedNetIncome: finiteOrNull(row.DEDUCT_PARENT_NETPROFIT),
    operatingProfit: finiteOrNull(row.OPERATE_PROFIT),
    operatingCashFlow,
    investingCashFlow: finiteOrNull(row.NETCASH_INVEST),
    financingCashFlow: finiteOrNull(row.NETCASH_FINANCE),
    capex,
    freeCashFlow: freeCashFlowFrom(operatingCashFlow, capex),
    totalAssets: finiteOrNull(row.TOTAL_ASSETS),
    totalLiabilities: finiteOrNull(row.TOTAL_LIABILITIES),
    totalEquity: finiteOrNull(row.TOTAL_EQUITY),
    cash: finiteOrNull(row.MONETARYFUNDS),
    accountsReceivable: finiteOrNull(row.ACCOUNTS_RECE),
    inventory: finiteOrNull(row.INVENTORY),
    accountsPayable: finiteOrNull(row.ACCOUNTS_PAYABLE),
    contractLiabilities: firstFiniteOrNull(
      row.CONTRACT_LIAB,
      row.CONTRACT_LIABILITY,
      row.CONTRACT_LIABILITIES,
      row.ADVANCE_RECEIVABLES
    ),
    debtAssetRatio: pctFromEastmoney(row.DEBT_ASSET_RATIO),
    currentRatio: pctFromEastmoney(row.CURRENT_RATIO)
  };
}

function deriveAshareSingleQuarterPoints(points) {
  const sorted = [...points].filter((point) => point.year && point.quarter).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const byPeriod = new Map(sorted.map((point) => [`${point.year}Q${point.quarter}`, point]));
  return sorted.map((point) => {
    const output = {
      ...point,
      sourcePeriodType: "single-quarter",
      derivation: point.quarter === 1 ? "Q1 uses disclosed period amount" : "single-quarter amount = current cumulative amount - prior cumulative amount"
    };
    for (const key of ASHARE_CUMULATIVE_FLOW_KEYS) {
      const current = finiteOrNull(point[key]);
      if (point.quarter === 1) {
        output[key] = current;
        continue;
      }
      const previous = byPeriod.get(`${point.year}Q${point.quarter - 1}`);
      const prior = finiteOrNull(previous?.[key]);
      output[key] = current != null && prior != null ? current - prior : null;
    }
    output.freeCashFlow = freeCashFlowFrom(output.operatingCashFlow, output.capex);
    return output;
  });
}

module.exports = {
  ASHARE_CUMULATIVE_FLOW_KEYS,
  yearFromReportDate,
  quarterFromReportDate,
  pctFromEastmoney,
  mergeFinancialRows,
  normalizeAshareFinancialPoint,
  deriveAshareSingleQuarterPoints
};
