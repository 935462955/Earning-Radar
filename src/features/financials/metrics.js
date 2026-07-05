const { finiteOrNull } = require("../../core/number");

const FINANCIAL_METRICS = [
  { key: "marketCap", label: "市值", kind: "market", unit: "money" },
  { key: "shareholderCount", label: "股东人数", kind: "holder", unit: "count" },
  { key: "revenue", label: "营收", kind: "flow", unit: "money" },
  { key: "netIncome", label: "归母净利润", kind: "flow", unit: "money" },
  { key: "operatingCashFlow", label: "经营现金流", kind: "flow", unit: "money" },
  { key: "capex", label: "资本开支", kind: "flow", unit: "money" },
  { key: "freeCashFlow", label: "自由现金流", kind: "flow", unit: "money" },
  { key: "operatingProfit", label: "经营利润", kind: "flow", unit: "money" },
  { key: "cash", label: "现金余额", kind: "stock", unit: "money" },
  { key: "contractLiabilities", label: "预收/合同负债", kind: "stock", unit: "money" },
  { key: "accountsReceivable", label: "应收账款", kind: "stock", unit: "money" },
  { key: "inventory", label: "存货", kind: "stock", unit: "money" },
  { key: "totalAssets", label: "总资产", kind: "stock", unit: "money" },
  { key: "totalLiabilities", label: "总负债", kind: "stock", unit: "money" },
  { key: "debtAssetRatio", label: "资产负债率", kind: "ratio", unit: "percent" }
];

function fiscalPeriodLabel(year, quarter) {
  return year && quarter ? `${year}Q${quarter}` : String(year || "");
}

function freeCashFlowFrom(operatingCashFlow, capex) {
  const operating = finiteOrNull(operatingCashFlow);
  const capitalExpenditure = finiteOrNull(capex);
  if (operating == null || capitalExpenditure == null) return null;
  return operating - Math.abs(capitalExpenditure);
}

module.exports = {
  FINANCIAL_METRICS,
  fiscalPeriodLabel,
  freeCashFlowFrom
};
