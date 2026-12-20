const test = require("node:test");
const assert = require("node:assert/strict");

const {
  mergeFinancialRows,
  normalizeAshareFinancialPoint,
  deriveAshareSingleQuarterPoints
} = require("../src/features/financials/asharePoints");
const {
  US_FINANCIAL_CONCEPTS,
  US_FLOW_KEYS,
  US_INSTANT_KEYS,
  buildUsStatementValues,
  hasUsQuarterlyAnchor,
  deriveUsQuarterlyFlowFactsFromYtd,
  deriveUsQ4FlowFacts
} = require("../src/features/financials/usFacts");

test("financial statement merge keeps disclosed details when another statement carries null placeholders", () => {
  const [merged] = mergeFinancialRows(
    [{ REPORT_DATE: "2026-03-31", SHORT_LOAN: 750, NOTE_RECE: 120 }],
    [{ REPORT_DATE: "2026-03-31", SHORT_LOAN: null, NOTE_RECE: "" }]
  );
  assert.equal(merged.SHORT_LOAN, 750);
  assert.equal(merged.NOTE_RECE, 120);
});

test("A-share normalization exposes detailed statement line items", () => {
  const point = normalizeAshareFinancialPoint({
    reportDate: "2026-03-31",
    RESEARCH_EXPENSE: 80,
    TRADE_FINASSET_NOTFVTPL: 1000,
    DERIVE_FINASSET: 12,
    NOTE_RECE: 120,
    CONTRACT_ASSET: 45,
    NONCURRENT_ASSET_1YEAR: 30,
    GOODWILL: 60,
    LONG_PREPAID_EXPENSE: 20,
    OTHER_EQUITY_INVEST: 70,
    OTHER_NONCURRENT_FINASSET: 90,
    SHORT_LOAN: 750,
    PREDICT_CURRENT_LIAB: 25,
    PREDICT_LIAB: 35,
    LONG_LOAN: 300,
    BOND_PAYABLE: 200,
    LONG_PAYABLE: 55,
    DEFER_TAX_LIAB: 65,
    BUY_SERVICES: 550,
    RECEIVE_INVEST_INCOME: 35,
    NETPROFIT: 95,
    CCE_ADD: -10
  });
  assert.equal(point.researchExpense, 80);
  assert.equal(point.tradingFinancialAssets, 1000);
  assert.equal(point.derivativeFinancialAssets, 12);
  assert.equal(point.notesReceivable, 120);
  assert.equal(point.contractAssets, 45);
  assert.equal(point.currentPortionNoncurrentAssets, 30);
  assert.equal(point.goodwill, 60);
  assert.equal(point.longTermPrepaidExpenses, 20);
  assert.equal(point.otherEquityInvestments, 70);
  assert.equal(point.otherNoncurrentFinancialAssets, 90);
  assert.equal(point.shortTermLoans, 750);
  assert.equal(point.currentProvisions, 25);
  assert.equal(point.noncurrentProvisions, 35);
  assert.equal(point.longTermDebt, 500);
  assert.equal(point.longTermPayables, 55);
  assert.equal(point.deferredTaxLiabilities, 65);
  assert.equal(point.cashPaidForGoods, 550);
  assert.equal(point.investmentIncomeCash, 35);
  assert.equal(point.netProfit, 95);
  assert.equal(point.netIncreaseInCash, -10);
});

test("detailed income and cash-flow line items are converted from YTD to single-quarter values", () => {
  const quarterly = deriveAshareSingleQuarterPoints([
    { year: 2026, quarter: 1, date: "2026-03-31", researchExpense: 80, cashPaidForGoods: 550 },
    { year: 2026, quarter: 2, date: "2026-06-30", researchExpense: 170, cashPaidForGoods: 1200 }
  ]);
  assert.equal(quarterly[1].researchExpense, 90);
  assert.equal(quarterly[1].cashPaidForGoods, 650);
});

test("US statement concept registry classifies expanded flow and instant metrics", () => {
  assert.ok(US_FINANCIAL_CONCEPTS.researchExpense.includes("ResearchAndDevelopmentExpense"));
  assert.ok(US_FINANCIAL_CONCEPTS.investingCashFlow.includes("NetCashProvidedByUsedInInvestingActivities"));
  assert.ok(US_FINANCIAL_CONCEPTS.fixedAssets.includes("PropertyPlantAndEquipmentNet"));
  assert.deepEqual(US_FINANCIAL_CONCEPTS.otherIncomeExpenseNet, ["NonoperatingIncomeExpense"]);
  assert.deepEqual(US_FINANCIAL_CONCEPTS.nonOperatingIncome, ["OtherNonoperatingIncomeExpense"]);
  assert.ok(US_FLOW_KEYS.includes("researchExpense"));
  assert.ok(US_FLOW_KEYS.includes("financingCashFlow"));
  assert.ok(US_FLOW_KEYS.includes("otherIncomeExpenseNet"));
  assert.ok(US_INSTANT_KEYS.includes("accountsPayable"));
  assert.ok(US_INSTANT_KEYS.includes("longTermDebt"));
});

test("US statement keeps total other income separate from the residual Other line", () => {
  const values = {
    operatingProfit: 39_696,
    otherIncomeExpenseNet: 37_716,
    nonOperatingIncome: -142,
    totalProfit: 77_412,
    incomeTaxExpense: 14_834,
    netIncome: 62_578
  };
  const output = buildUsStatementValues((key) => values[key]);
  assert.equal(output.otherIncomeExpenseNet, 37_716);
  assert.equal(output.nonOperatingIncome, -142);
  assert.equal(output.operatingProfit + output.otherIncomeExpenseNet, output.totalProfit);
});

test("US statement normalization derives margins, ratios and coverage without turning missing facts into zero", () => {
  const values = {
    revenue: 1000,
    grossProfit: 400,
    totalAssets: 2000,
    totalLiabilities: 900,
    currentAssets: 600,
    currentLiabilities: 300,
    operatingCashFlow: 250,
    capex: 100,
    assetImpairmentIncome: 20,
    operatingLeaseLiabilityCurrent: 30,
    operatingLeaseLiabilityNoncurrent: 70,
    financeLeaseLiabilities: 25
  };
  const output = buildUsStatementValues((key) => values[key]);
  assert.equal(output.operatingCost, 600);
  assert.equal(output.currentRatio, 2);
  assert.equal(output.debtAssetRatio, 0.45);
  assert.equal(output.freeCashFlow, 150);
  assert.equal(output.assetImpairmentIncome, -20);
  assert.equal(output.leaseLiabilities, 125);
  assert.equal(output.inventory, null);
  assert.ok(output.statementCoverage.income.available > 0);
});

test("US detailed flow facts are converted from YTD to single-quarter values", () => {
  const facts = {
    facts: {
      "us-gaap": {
        ResearchAndDevelopmentExpense: {
          units: {
            USD: [
              { val: 80, start: "2026-06-01", end: "2026-08-31", filed: "2026-09-10", form: "10-Q" },
              { val: 170, start: "2026-06-01", end: "2026-11-30", filed: "2026-12-10", form: "10-Q" },
              { val: 270, start: "2026-06-01", end: "2027-02-28", filed: "2027-03-10", form: "10-Q" }
            ]
          }
        }
      }
    }
  };
  const quarterly = deriveUsQuarterlyFlowFactsFromYtd(
    facts,
    ["ResearchAndDevelopmentExpense"],
    "USD",
    { fiscalYearEnd: { month: 5, day: 31, key: "05-31" } }
  );
  assert.equal(quarterly.get("2027Q1").value, 80);
  assert.equal(quarterly.get("2027Q2").value, 90);
  assert.equal(quarterly.get("2027Q3").value, 100);
});

test("US Q4 derivation applies to newly mapped detailed flow metrics", () => {
  const annualPoint = {
    year: 2027,
    value: 400,
    date: "2027-05-31",
    concept: "ResearchAndDevelopmentExpense",
    fp: "FY"
  };
  const annualMaps = { researchExpense: new Map([[2027, annualPoint]]) };
  const quarterlyMaps = {
    researchExpense: new Map([
      ["2027Q1", { year: 2027, quarter: 1, value: 80, date: "2026-08-31", concept: annualPoint.concept }],
      ["2027Q2", { year: 2027, quarter: 2, value: 90, date: "2026-11-30", concept: annualPoint.concept }],
      ["2027Q3", { year: 2027, quarter: 3, value: 100, date: "2027-02-28", concept: annualPoint.concept }]
    ])
  };
  deriveUsQ4FlowFacts(annualMaps, quarterlyMaps);
  assert.equal(quarterlyMaps.researchExpense.get("2027Q4").value, 130);
  assert.equal(quarterlyMaps.researchExpense.get("2027Q4").derivation, "FY - Q1 - Q2 - Q3");
});

test("US quarterly timeline excludes balance-only comparison periods", () => {
  assert.equal(hasUsQuarterlyAnchor({ totalAssets: 1000, cash: 200 }), false);
  assert.equal(hasUsQuarterlyAnchor({ totalAssets: 1000, revenue: 300 }), true);
  assert.equal(hasUsQuarterlyAnchor({ operatingCashFlow: 0 }), true);
});
