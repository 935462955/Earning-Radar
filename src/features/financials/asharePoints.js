const { ashareDate } = require("../../core/date");
const { finiteOrNull, firstFiniteOrNull } = require("../../core/number");
const { fiscalPeriodLabel, freeCashFlowFrom } = require("./metrics");

const ASHARE_CUMULATIVE_FLOW_KEYS = [
  "revenue",
  "netProfit",
  "netIncome",
  "deductedNetIncome",
  "operatingProfit",
  "operatingCost",
  "researchExpense",
  "taxesAndSurcharges",
  "salesExpense",
  "managementExpense",
  "financeExpense",
  "interestExpense",
  "interestIncome",
  "fairValueChangeIncome",
  "investmentIncome",
  "assetImpairmentIncome",
  "creditImpairmentIncome",
  "otherIncome",
  "nonOperatingIncome",
  "nonOperatingExpense",
  "totalProfit",
  "incomeTaxExpense",
  "operatingCashFlow",
  "investingCashFlow",
  "financingCashFlow",
  "capex",
  "cashReceivedFromSales",
  "taxRefundsReceived",
  "otherOperatingCashReceived",
  "cashPaidForGoods",
  "cashPaidToEmployees",
  "taxesPaid",
  "otherOperatingCashPaid",
  "investmentWithdrawals",
  "investmentIncomeCash",
  "assetDisposalCashReceived",
  "subsidiaryDisposalCashReceived",
  "otherInvestingCashReceived",
  "investmentsPaid",
  "subsidiaryAcquisitionCashPaid",
  "otherInvestingCashPaid",
  "capitalContributionsReceived",
  "loansReceived",
  "bondsIssued",
  "otherFinancingCashReceived",
  "debtRepaid",
  "dividendsInterestPaid",
  "subsidiaryEquityPurchases",
  "otherFinancingCashPaid",
  "exchangeRateEffect",
  "netIncreaseInCash"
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

function sumFiniteOrNull(...values) {
  const numbers = values.map(finiteOrNull).filter((value) => value != null);
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) : null;
}

function mergeFinancialRows(...rowSets) {
  const byDate = new Map();
  for (const rows of rowSets) {
    for (const row of rows || []) {
      const reportDate = ashareDate(row.REPORT_DATE || row.REPORTDATE);
      if (!reportDate) continue;
      const disclosedFields = Object.fromEntries(
        Object.entries(row).filter(([, value]) => value != null && value !== "")
      );
      byDate.set(reportDate, { ...(byDate.get(reportDate) || {}), ...disclosedFields, reportDate });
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
    netProfit: finiteOrNull(row.NETPROFIT),
    netIncome: finiteOrNull(row.PARENT_NETPROFIT),
    deductedNetIncome: finiteOrNull(row.DEDUCT_PARENT_NETPROFIT),
    operatingProfit: finiteOrNull(row.OPERATE_PROFIT),
    operatingCost: finiteOrNull(row.OPERATE_COST),
    researchExpense: finiteOrNull(row.RESEARCH_EXPENSE),
    taxesAndSurcharges: finiteOrNull(row.OPERATE_TAX_ADD),
    salesExpense: finiteOrNull(row.SALE_EXPENSE),
    managementExpense: finiteOrNull(row.MANAGE_EXPENSE),
    financeExpense: finiteOrNull(row.FINANCE_EXPENSE),
    interestExpense: finiteOrNull(row.FE_INTEREST_EXPENSE),
    interestIncome: finiteOrNull(row.FE_INTEREST_INCOME),
    fairValueChangeIncome: finiteOrNull(row.FAIRVALUE_CHANGE_INCOME),
    investmentIncome: finiteOrNull(row.INVEST_INCOME),
    assetImpairmentIncome: finiteOrNull(row.ASSET_IMPAIRMENT_INCOME),
    creditImpairmentIncome: finiteOrNull(row.CREDIT_IMPAIRMENT_INCOME),
    otherIncome: finiteOrNull(row.OTHER_INCOME),
    nonOperatingIncome: finiteOrNull(row.NONBUSINESS_INCOME),
    nonOperatingExpense: finiteOrNull(row.NONBUSINESS_EXPENSE),
    totalProfit: finiteOrNull(row.TOTAL_PROFIT),
    incomeTaxExpense: finiteOrNull(row.INCOME_TAX),
    operatingCashFlow,
    investingCashFlow: finiteOrNull(row.NETCASH_INVEST),
    financingCashFlow: finiteOrNull(row.NETCASH_FINANCE),
    capex,
    freeCashFlow: freeCashFlowFrom(operatingCashFlow, capex),
    cashReceivedFromSales: finiteOrNull(row.SALES_SERVICES),
    taxRefundsReceived: finiteOrNull(row.RECEIVE_TAX_REFUND),
    otherOperatingCashReceived: finiteOrNull(row.RECEIVE_OTHER_OPERATE),
    cashPaidForGoods: finiteOrNull(row.BUY_SERVICES),
    cashPaidToEmployees: finiteOrNull(row.PAY_STAFF_CASH),
    taxesPaid: finiteOrNull(row.PAY_ALL_TAX),
    otherOperatingCashPaid: finiteOrNull(row.PAY_OTHER_OPERATE),
    investmentWithdrawals: finiteOrNull(row.WITHDRAW_INVEST),
    investmentIncomeCash: finiteOrNull(row.RECEIVE_INVEST_INCOME),
    assetDisposalCashReceived: finiteOrNull(row.DISPOSAL_LONG_ASSET),
    subsidiaryDisposalCashReceived: finiteOrNull(row.DISPOSAL_SUBSIDIARY_OTHER),
    otherInvestingCashReceived: finiteOrNull(row.RECEIVE_OTHER_INVEST),
    investmentsPaid: finiteOrNull(row.INVEST_PAY_CASH),
    subsidiaryAcquisitionCashPaid: finiteOrNull(row.OBTAIN_SUBSIDIARY_OTHER),
    otherInvestingCashPaid: finiteOrNull(row.PAY_OTHER_INVEST),
    capitalContributionsReceived: finiteOrNull(row.ACCEPT_INVEST_CASH),
    loansReceived: finiteOrNull(row.RECEIVE_LOAN_CASH),
    bondsIssued: finiteOrNull(row.ISSUE_BOND),
    otherFinancingCashReceived: finiteOrNull(row.RECEIVE_OTHER_FINANCE),
    debtRepaid: finiteOrNull(row.PAY_DEBT_CASH),
    dividendsInterestPaid: finiteOrNull(row.ASSIGN_DIVIDEND_PORFIT),
    subsidiaryEquityPurchases: finiteOrNull(row.BUY_SUBSIDIARY_EQUITY),
    otherFinancingCashPaid: finiteOrNull(row.PAY_OTHER_FINANCE),
    exchangeRateEffect: finiteOrNull(row.RATE_CHANGE_EFFECT),
    netIncreaseInCash: finiteOrNull(row.CCE_ADD),
    beginningCash: finiteOrNull(row.BEGIN_CCE),
    endingCash: finiteOrNull(row.END_CCE),
    totalAssets: finiteOrNull(row.TOTAL_ASSETS),
    totalLiabilities: finiteOrNull(row.TOTAL_LIABILITIES),
    totalEquity: finiteOrNull(row.TOTAL_EQUITY),
    cash: finiteOrNull(row.MONETARYFUNDS),
    tradingFinancialAssets: firstFiniteOrNull(row.TRADE_FINASSET_NOTFVTPL, row.TRADE_FINASSET),
    derivativeFinancialAssets: finiteOrNull(row.DERIVE_FINASSET),
    accountsReceivable: finiteOrNull(row.ACCOUNTS_RECE),
    notesReceivable: finiteOrNull(row.NOTE_RECE),
    financeReceivable: finiteOrNull(row.FINANCE_RECE),
    prepayments: finiteOrNull(row.PREPAYMENT),
    otherReceivables: finiteOrNull(row.TOTAL_OTHER_RECE),
    inventory: finiteOrNull(row.INVENTORY),
    contractAssets: finiteOrNull(row.CONTRACT_ASSET),
    heldForSaleAssets: firstFiniteOrNull(row.HOLDSALE_ASSET, row.DIV_HOLDSALE_ASSET),
    currentPortionNoncurrentAssets: finiteOrNull(row.NONCURRENT_ASSET_1YEAR),
    otherCurrentAssets: finiteOrNull(row.OTHER_CURRENT_ASSET),
    fixedAssets: finiteOrNull(row.FIXED_ASSET),
    constructionInProgress: finiteOrNull(row.CIP),
    rightOfUseAssets: finiteOrNull(row.USERIGHT_ASSET),
    intangibleAssets: finiteOrNull(row.INTANGIBLE_ASSET),
    goodwill: finiteOrNull(row.GOODWILL),
    developmentCosts: finiteOrNull(row.DEV_EXPENSE),
    longTermPrepaidExpenses: finiteOrNull(row.LONG_PREPAID_EXPENSE),
    investmentProperties: finiteOrNull(row.INVEST_REALESTATE),
    longTermReceivables: finiteOrNull(row.LONG_RECE),
    debtInvestments: finiteOrNull(row.CREDITOR_INVEST),
    otherDebtInvestments: finiteOrNull(row.OTHER_CREDITOR_INVEST),
    otherEquityInvestments: finiteOrNull(row.OTHER_EQUITY_INVEST),
    otherNoncurrentFinancialAssets: finiteOrNull(row.OTHER_NONCURRENT_FINASSET),
    longTermEquityInvestment: finiteOrNull(row.LONG_EQUITY_INVEST),
    deferredTaxAssets: finiteOrNull(row.DEFER_TAX_ASSET),
    otherNoncurrentAssets: finiteOrNull(row.OTHER_NONCURRENT_ASSET),
    accountsPayable: finiteOrNull(row.ACCOUNTS_PAYABLE),
    notesPayable: finiteOrNull(row.NOTE_PAYABLE),
    shortTermLoans: finiteOrNull(row.SHORT_LOAN),
    tradingFinancialLiabilities: finiteOrNull(row.TRADE_FINLIAB),
    derivativeFinancialLiabilities: finiteOrNull(row.DERIVE_FINLIAB),
    employeeCompensationPayable: finiteOrNull(row.STAFF_SALARY_PAYABLE),
    taxesPayable: finiteOrNull(row.TAX_PAYABLE),
    otherPayables: finiteOrNull(row.TOTAL_OTHER_PAYABLE),
    heldForSaleLiabilities: firstFiniteOrNull(row.HOLDSALE_LIAB, row.DIV_HOLDSALE_LIAB),
    otherCurrentLiabilities: finiteOrNull(row.OTHER_CURRENT_LIAB),
    currentPortionNoncurrentLiabilities: finiteOrNull(row.NONCURRENT_LIAB_1YEAR),
    currentProvisions: finiteOrNull(row.PREDICT_CURRENT_LIAB),
    noncurrentProvisions: finiteOrNull(row.PREDICT_LIAB),
    longTermDebt: sumFiniteOrNull(row.LONG_LOAN, row.BOND_PAYABLE),
    longTermPayables: finiteOrNull(row.LONG_PAYABLE),
    specialPayables: finiteOrNull(row.SPECIAL_PAYABLE),
    leaseLiabilities: finiteOrNull(row.LEASE_LIAB),
    deferredTaxLiabilities: finiteOrNull(row.DEFER_TAX_LIAB),
    deferredIncome: finiteOrNull(row.DEFER_INCOME),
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
