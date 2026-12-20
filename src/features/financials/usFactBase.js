const { daysBetween } = require("../../core/date");
const { fiscalPeriodLabel } = require("./metrics");

const US_FINANCIAL_CONCEPTS = {
  revenue: [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet"
  ],
  netIncome: ["NetIncomeLoss", "ProfitLoss"],
  grossProfit: ["GrossProfit"],
  operatingProfit: ["OperatingIncomeLoss"],
  operatingCost: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfServices"],
  researchExpense: [
    "ResearchAndDevelopmentExpense",
    "ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost"
  ],
  salesExpense: ["SellingAndMarketingExpense", "SellingExpense"],
  managementExpense: ["GeneralAndAdministrativeExpense"],
  sellingGeneralAdministrativeExpense: ["SellingGeneralAndAdministrativeExpense"],
  financeExpense: ["InterestExpenseNonOperating", "InterestExpense"],
  interestIncome: ["InvestmentIncomeInterest", "InterestIncomeExpenseNonoperatingNet"],
  investmentIncome: ["InvestmentIncomeNet", "IncomeLossFromEquityMethodInvestments"],
  fairValueChangeIncome: ["GainLossOnInvestments", "InvestmentIncomeInterestAndDividend"],
  assetImpairmentIncome: [
    "GoodwillAndIntangibleAssetImpairment",
    "ImpairmentOfIntangibleAssetsExcludingGoodwill",
    "GoodwillImpairmentLoss"
  ],
  creditImpairmentIncome: ["ProvisionForDoubtfulAccounts", "ProvisionForLoanLeaseAndOtherLosses"],
  otherIncomeExpenseNet: ["NonoperatingIncomeExpense"],
  nonOperatingIncome: ["OtherNonoperatingIncomeExpense"],
  totalProfit: [
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"
  ],
  incomeTaxExpense: ["IncomeTaxExpenseBenefit", "IncomeTaxExpenseBenefitContinuingOperations"],
  operatingCashFlow: [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"
  ],
  investingCashFlow: [
    "NetCashProvidedByUsedInInvestingActivities",
    "NetCashProvidedByUsedInInvestingActivitiesContinuingOperations"
  ],
  financingCashFlow: [
    "NetCashProvidedByUsedInFinancingActivities",
    "NetCashProvidedByUsedInFinancingActivitiesContinuingOperations"
  ],
  capex: [
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
    "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets"
  ],
  investmentWithdrawals: [
    "ProceedsFromSaleMaturityAndPrepaymentOfInvestments",
    "ProceedsFromSaleMaturityAndCollectionsOfInvestments",
    "ProceedsFromMaturitiesPrepaymentsAndCallsOfAvailableForSaleSecurities",
    "ProceedsFromSaleAndMaturityOfAvailableForSaleSecurities"
  ],
  assetDisposalCashReceived: [
    "ProceedsFromSaleOfPropertyPlantAndEquipment",
    "ProceedsFromSaleOfBuildings",
    "ProceedsFromSaleOfPropertyHeldForSale"
  ],
  investmentsPaid: ["PaymentsToAcquireInvestments", "PaymentsToAcquireShorttermInvestments"],
  subsidiaryAcquisitionCashPaid: [
    "PaymentsToAcquireBusinessesNetOfCashAcquired",
    "PaymentsToAcquireBusinessesGross"
  ],
  capitalContributionsReceived: ["ProceedsFromStockOptionsExercised", "ProceedsFromIssuanceOfCommonStock"],
  loansReceived: [
    "ProceedsFromIssuanceOfDebt",
    "ProceedsFromDebtNetOfIssuanceCosts",
    "ProceedsFromIssuanceOfLongTermDebt",
    "ProceedsFromIssuanceOfSeniorLongTermDebt",
    "ProceedsFromShortTermDebt",
    "ProceedsFromIssuanceOfCommercialPaper"
  ],
  bondsIssued: ["ProceedsFromIssuanceOfDebtSecurities"],
  debtRepaid: ["RepaymentsOfDebt", "RepaymentsOfLongTermDebt", "RepaymentsOfShortTermDebt"],
  dividendsInterestPaid: ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "DividendsCommonStockCash"],
  exchangeRateEffect: [
    "EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    "EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations"
  ],
  netIncreaseInCash: [
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect",
    "CashAndCashEquivalentsPeriodIncreaseDecrease"
  ],
  contractLiabilities: [
    "ContractWithCustomerLiabilityCurrent",
    "ContractWithCustomerLiability",
    "DeferredRevenueCurrent",
    "DeferredRevenue"
  ],
  totalAssets: ["Assets"],
  currentAssets: ["AssetsCurrent"],
  totalLiabilities: ["Liabilities"],
  currentLiabilities: ["LiabilitiesCurrent"],
  noncurrentLiabilities: ["LiabilitiesNoncurrent"],
  liabilitiesAndEquity: ["LiabilitiesAndStockholdersEquity"],
  totalEquity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
  accountsReceivable: ["AccountsReceivableNetCurrent", "AccountsReceivableNet"],
  notesReceivable: ["NotesReceivableNetCurrent"],
  prepayments: ["PrepaidExpenseAndOtherAssetsCurrent"],
  otherReceivables: ["OtherReceivablesNetCurrent"],
  inventory: ["InventoryNet"],
  otherCurrentAssets: ["OtherAssetsCurrent"],
  fixedAssets: ["PropertyPlantAndEquipmentNet"],
  constructionInProgress: ["ConstructionInProgressNetOfAllowanceForImpairment"],
  rightOfUseAssets: ["OperatingLeaseRightOfUseAsset", "FinanceLeaseRightOfUseAsset"],
  intangibleAssets: ["IntangibleAssetsNetExcludingGoodwill", "FiniteLivedIntangibleAssetsNet"],
  goodwill: ["Goodwill"],
  longTermEquityInvestment: ["EquityMethodInvestments"],
  deferredTaxAssets: ["DeferredIncomeTaxAssetsNet", "DeferredTaxAssetsNet"],
  otherNoncurrentAssets: ["OtherAssetsNoncurrent"],
  shortTermLoans: ["ShortTermBorrowings", "ShortTermDebtCurrent"],
  currentPortionNoncurrentLiabilities: ["DebtCurrent", "LongTermDebtCurrent", "NotesPayableCurrent"],
  longTermDebt: ["LongTermDebt", "LongTermNotesPayable", "DebtInstrumentCarryingAmount"],
  accountsPayable: ["AccountsPayableCurrent", "AccountsPayable"],
  employeeCompensationPayable: ["EmployeeRelatedLiabilitiesCurrent"],
  taxesPayable: ["TaxesPayableCurrent", "AccruedIncomeTaxesCurrent"],
  otherPayables: ["OtherPayablesCurrent"],
  otherCurrentLiabilities: ["OtherLiabilitiesCurrent"],
  leaseLiabilities: [],
  operatingLeaseLiabilities: ["OperatingLeaseLiability"],
  operatingLeaseLiabilityCurrent: ["OperatingLeaseLiabilityCurrent"],
  operatingLeaseLiabilityNoncurrent: ["OperatingLeaseLiabilityNoncurrent"],
  financeLeaseLiabilities: ["FinanceLeaseLiability"],
  financeLeaseLiabilityCurrent: ["FinanceLeaseLiabilityCurrent"],
  financeLeaseLiabilityNoncurrent: ["FinanceLeaseLiabilityNoncurrent"],
  deferredIncome: ["ContractWithCustomerLiabilityNoncurrent", "DeferredRevenueNoncurrent"]
};

const US_FLOW_KEYS = [
  "revenue",
  "netIncome",
  "grossProfit",
  "operatingProfit",
  "operatingCost",
  "researchExpense",
  "salesExpense",
  "managementExpense",
  "sellingGeneralAdministrativeExpense",
  "financeExpense",
  "interestIncome",
  "investmentIncome",
  "fairValueChangeIncome",
  "assetImpairmentIncome",
  "creditImpairmentIncome",
  "otherIncomeExpenseNet",
  "nonOperatingIncome",
  "totalProfit",
  "incomeTaxExpense",
  "operatingCashFlow",
  "investingCashFlow",
  "financingCashFlow",
  "capex",
  "investmentWithdrawals",
  "assetDisposalCashReceived",
  "investmentsPaid",
  "subsidiaryAcquisitionCashPaid",
  "capitalContributionsReceived",
  "loansReceived",
  "bondsIssued",
  "debtRepaid",
  "dividendsInterestPaid",
  "exchangeRateEffect",
  "netIncreaseInCash"
];

const US_INSTANT_KEYS = Object.keys(US_FINANCIAL_CONCEPTS).filter((key) => !US_FLOW_KEYS.includes(key));
const US_Q4_DERIVED_FLOW_KEYS = US_FLOW_KEYS;

function unitFactsForConcept(facts, concept, unit = "USD") {
  return facts?.facts?.["us-gaap"]?.[concept]?.units?.[unit] || [];
}

function unitFactsForAnyNamespace(facts, namespace, concept, unit = "shares") {
  return facts?.facts?.[namespace]?.[concept]?.units?.[unit] || [];
}

function normalizeFiscalYearEnd(value) {
  if (value && Number.isFinite(Number(value.month)) && Number.isFinite(Number(value.day))) {
    const month = Number(value.month);
    const day = Number(value.day);
    return {
      month,
      day,
      key: `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    };
  }
  const match = String(value || "").match(/^(\d{2})-(\d{2})$/);
  if (match) {
    return { month: Number(match[1]), day: Number(match[2]), key: `${match[1]}-${match[2]}` };
  }
  return { month: 12, day: 31, key: "12-31" };
}

function inferUsFiscalYearEnd(facts) {
  const counts = new Map();
  const gaapFacts = facts?.facts?.["us-gaap"] || {};
  for (const conceptFacts of Object.values(gaapFacts)) {
    for (const unitRows of Object.values(conceptFacts?.units || {})) {
      if (!Array.isArray(unitRows)) continue;
      for (const fact of unitRows) {
        if (!["10-K", "20-F", "40-F"].includes(fact.form)) continue;
        if (fact.fp !== "FY" || !fact.start || !fact.end) continue;
        const duration = daysBetween(fact.start, fact.end);
        if (duration != null && duration < 250) continue;
        const match = String(fact.end).match(/^\d{4}-(\d{2})-(\d{2})$/);
        if (!match) continue;
        const key = `${match[1]}-${match[2]}`;
        const current = counts.get(key) || { key, count: 0, latestFiled: "" };
        current.count += 1;
        if (String(fact.filed || "").localeCompare(current.latestFiled) > 0) {
          current.latestFiled = String(fact.filed || "");
        }
        counts.set(key, current);
      }
    }
  }
  const best = [...counts.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return String(b.latestFiled || "").localeCompare(String(a.latestFiled || ""));
  })[0];
  return normalizeFiscalYearEnd(best?.key);
}

function inferUsFiscalPeriodFromEnd(end, fiscalYearEnd) {
  const match = String(end || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const fyEnd = normalizeFiscalYearEnd(fiscalYearEnd);
  const afterFiscalYearEnd = month > fyEnd.month || (month === fyEnd.month && day > fyEnd.day);
  const fiscalYear = afterFiscalYearEnd ? year + 1 : year;
  const fiscalStartMonth = (fyEnd.month % 12) + 1;
  const monthOffset = (month - fiscalStartMonth + 12) % 12;
  const quarter = Math.min(4, Math.max(1, Math.floor(monthOffset / 3) + 1));
  return {
    year: fiscalYear,
    quarter,
    key: `${fiscalYear}Q${quarter}`,
    periodLabel: fiscalPeriodLabel(fiscalYear, quarter)
  };
}

function usQuarterFramePeriod(fact, instant = false) {
  const framePattern = instant ? /^CY(\d{4})Q([1-4])I$/ : /^CY(\d{4})Q([1-4])$/;
  const match = framePattern.exec(fact.frame || "");
  if (!match) return null;
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  return {
    year,
    quarter,
    key: `${year}Q${quarter}`,
    periodLabel: fiscalPeriodLabel(year, quarter)
  };
}

function usQuarterlyFactPeriod(fact, options = {}) {
  const instant = options.instant === true;
  const fiscalPeriod = inferUsFiscalPeriodFromEnd(fact.end, options.fiscalYearEnd);
  const framePeriod = usQuarterFramePeriod(fact, instant);
  if (instant) {
    return fiscalPeriod || framePeriod;
  }
  const duration = daysBetween(fact.start, fact.end);
  const isSingleQuarter = duration != null && duration >= 60 && duration <= 120;
  if (isSingleQuarter && fiscalPeriod) return fiscalPeriod;
  return framePeriod;
}

function setPreferredFinancialPoint(map, key, point) {
  const current = map.get(key);
  if (
    !current ||
    point.conceptRank < current.conceptRank ||
    (point.conceptRank === current.conceptRank &&
      String(point.filed || "").localeCompare(String(current.filed || "")) > 0)
  ) {
    map.set(key, point);
  }
}

function pickUsAnnualFacts(facts, concepts, unit = "USD") {
  const yearly = new Map();
  for (const [conceptRank, concept] of concepts.entries()) {
    const rows = unitFactsForConcept(facts, concept, unit)
      .filter((fact) => Number.isFinite(Number(fact.val)))
      .filter((fact) => ["10-K", "20-F", "40-F"].includes(fact.form))
      .filter((fact) => fact.fp === "FY" && fact.end)
      .filter((fact) => {
        const duration = daysBetween(fact.start, fact.end);
        return !duration || duration >= 250;
      })
      .sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")));
    for (const fact of rows) {
      const year = Number(String(fact.end).slice(0, 4));
      const current = yearly.get(year);
      if (
        !current ||
        (current.conceptRank === conceptRank &&
          String(fact.filed || "").localeCompare(String(current.filed || "")) > 0)
      ) {
        yearly.set(year, {
          year,
          date: fact.end,
          start: fact.start || "",
          value: Number(fact.val),
          concept,
          filed: fact.filed || "",
          frame: fact.frame || "",
          form: fact.form || "",
          fy: fact.fy || "",
          fp: fact.fp || "",
          conceptRank
        });
      }
    }
  }
  return yearly;
}

function pickUsQuarterlyFacts(facts, concepts, options = {}) {
  const unit = options.unit || "USD";
  const instant = options.instant === true;
  const quarterly = new Map();
  for (const [conceptRank, concept] of concepts.entries()) {
    const rows = unitFactsForConcept(facts, concept, unit)
      .filter((fact) => Number.isFinite(Number(fact.val)))
      .filter((fact) => ["10-Q", "10-K", "20-F", "40-F"].includes(fact.form))
      .sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")));
    for (const fact of rows) {
      const period = usQuarterlyFactPeriod(fact, {
        instant,
        fiscalYearEnd: options.fiscalYearEnd
      });
      if (!period) continue;
      setPreferredFinancialPoint(quarterly, period.key, {
        year: period.year,
        quarter: period.quarter,
        periodLabel: period.periodLabel,
        date: fact.end || "",
        start: fact.start || "",
        value: Number(fact.val),
        concept,
        filed: fact.filed || "",
        frame: fact.frame || "",
        form: fact.form || "",
        fy: fact.fy || "",
        fp: fact.fp || "",
        conceptRank
      });
    }
  }
  return quarterly;
}


module.exports = {
  US_FINANCIAL_CONCEPTS,
  US_FLOW_KEYS,
  US_INSTANT_KEYS,
  US_Q4_DERIVED_FLOW_KEYS,
  unitFactsForConcept,
  unitFactsForAnyNamespace,
  normalizeFiscalYearEnd,
  inferUsFiscalYearEnd,
  inferUsFiscalPeriodFromEnd,
  usQuarterFramePeriod,
  usQuarterlyFactPeriod,
  setPreferredFinancialPoint,
  pickUsAnnualFacts,
  pickUsQuarterlyFacts
};
