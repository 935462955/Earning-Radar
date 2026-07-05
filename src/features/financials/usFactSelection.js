const { toDateOnly, parseDate, addDays, daysBetween } = require("../../core/date");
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
  operatingCashFlow: [
    "NetCashProvidedByUsedInOperatingActivities",
    "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"
  ],
  capex: [
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "PaymentsToAcquireProductiveAssets",
    "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets"
  ],
  contractLiabilities: [
    "ContractWithCustomerLiabilityCurrent",
    "ContractWithCustomerLiability",
    "DeferredRevenueCurrent",
    "DeferredRevenue"
  ],
  totalAssets: ["Assets"],
  totalLiabilities: ["Liabilities"],
  currentLiabilities: ["LiabilitiesCurrent"],
  noncurrentLiabilities: ["LiabilitiesNoncurrent"],
  liabilitiesAndEquity: ["LiabilitiesAndStockholdersEquity"],
  totalEquity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
  accountsReceivable: ["AccountsReceivableNetCurrent", "AccountsReceivableNet"],
  inventory: ["InventoryNet"]
};

const US_Q4_DERIVED_FLOW_KEYS = [
  "revenue",
  "netIncome",
  "grossProfit",
  "operatingProfit",
  "operatingCashFlow",
  "capex"
];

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

function derivedFinancialPoint(base, value, concept, derivation) {
  return {
    ...(base || {}),
    value,
    concept,
    derived: true,
    derivation,
    conceptRank: 999
  };
}

function fillDerivedUsLiabilities(maps) {
  const totalMap = maps.totalLiabilities;
  if (!totalMap) return 0;
  const keys = new Set([
    ...[...totalMap.keys()],
    ...[...(maps.currentLiabilities?.keys() || [])],
    ...[...(maps.noncurrentLiabilities?.keys() || [])],
    ...[...(maps.totalAssets?.keys() || [])],
    ...[...(maps.totalEquity?.keys() || [])],
    ...[...(maps.liabilitiesAndEquity?.keys() || [])]
  ]);
  let filled = 0;
  for (const key of keys) {
    if (totalMap.get(key)?.value != null) continue;
    const current = maps.currentLiabilities?.get(key);
    const noncurrent = maps.noncurrentLiabilities?.get(key);
    if (Number.isFinite(current?.value) && Number.isFinite(noncurrent?.value)) {
      totalMap.set(
        key,
        derivedFinancialPoint(
          current,
          current.value + noncurrent.value,
          "LiabilitiesCurrent+LiabilitiesNoncurrent",
          "Total liabilities derived from current liabilities plus noncurrent liabilities"
        )
      );
      filled += 1;
      continue;
    }
    const assets = maps.totalAssets?.get(key);
    const equity = maps.totalEquity?.get(key);
    if (Number.isFinite(assets?.value) && Number.isFinite(equity?.value) && assets.value >= equity.value) {
      totalMap.set(
        key,
        derivedFinancialPoint(
          assets,
          assets.value - equity.value,
          "Assets-StockholdersEquity",
          "Total liabilities derived from total assets minus stockholders' equity"
        )
      );
      filled += 1;
      continue;
    }
    const liabilitiesAndEquity = maps.liabilitiesAndEquity?.get(key);
    if (
      Number.isFinite(liabilitiesAndEquity?.value) &&
      Number.isFinite(equity?.value) &&
      liabilitiesAndEquity.value >= equity.value
    ) {
      totalMap.set(
        key,
        derivedFinancialPoint(
          liabilitiesAndEquity,
          liabilitiesAndEquity.value - equity.value,
          "LiabilitiesAndStockholdersEquity-StockholdersEquity",
          "Total liabilities derived from liabilities and stockholders' equity minus stockholders' equity"
        )
      );
      filled += 1;
    }
  }
  return filled;
}

function pickUsYtdFlowFacts(facts, concepts, unit = "USD", options = {}) {
  const ytd = new Map();
  for (const [conceptRank, concept] of concepts.entries()) {
    const rows = unitFactsForConcept(facts, concept, unit)
      .filter((fact) => Number.isFinite(Number(fact.val)))
      .filter((fact) => ["10-Q", "20-F", "40-F"].includes(fact.form))
      .filter((fact) => fact.start && fact.end);
    for (const fact of rows) {
      const period =
        inferUsFiscalPeriodFromEnd(fact.end, options.fiscalYearEnd) ||
        usQuarterFramePeriod(fact, false);
      if (!period || ![1, 2, 3].includes(period.quarter)) continue;
      const duration = daysBetween(fact.start, fact.end);
      const isSingleQuarter = duration != null && duration >= 60 && duration <= 120;
      const isYtd = period.quarter === 1 || !isSingleQuarter;
      if (!isYtd) continue;
      const key = period.key;
      setPreferredFinancialPoint(ytd, key, {
        year: period.year,
        quarter: period.quarter,
        periodLabel: period.periodLabel,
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
  return ytd;
}

function deriveUsQuarterlyFlowFactsFromYtd(facts, concepts, unit = "USD", options = {}) {
  const ytd = pickUsYtdFlowFacts(facts, concepts, unit, options);
  const quarterly = new Map();
  const years = [...new Set([...ytd.values()].map((point) => point.year))].sort((a, b) => a - b);
  for (const year of years) {
    let previous = null;
    for (const quarter of [1, 2, 3]) {
      const key = `${year}Q${quarter}`;
      const current = ytd.get(key);
      if (!current) continue;
      if (quarter > 1 && (!previous || current.concept !== previous.concept)) {
        previous = current;
        continue;
      }
      const value = quarter === 1 ? Number(current.value) : Number(current.value) - Number(previous.value);
      quarterly.set(key, {
        ...current,
        value,
        derived: true,
        derivation: quarter === 1 ? "YTD Q1 equals single quarter" : `YTD Q${quarter} - YTD Q${quarter - 1}`
      });
      previous = current;
    }
  }
  return quarterly;
}

function mergeDerivedQuarterlyFacts(baseMap, derivedMap) {
  for (const [key, point] of derivedMap.entries()) {
    const current = baseMap.get(key);
    if (current && Number.isFinite(Number(current.value))) continue;
    baseMap.set(key, point);
  }
  return baseMap;
}

function canDeriveUsFiscalQ4(annualPoint) {
  if (!annualPoint || !Number.isFinite(Number(annualPoint.value))) return false;
  if (annualPoint.fp && annualPoint.fp !== "FY") return false;
  if (!annualPoint.date) return false;
  return true;
}

function deriveUsQ4FlowFacts(annualMaps, quarterlyMaps) {
  for (const key of US_Q4_DERIVED_FLOW_KEYS) {
    const annualMap = annualMaps[key];
    const quarterMap = quarterlyMaps[key];
    if (!annualMap || !quarterMap) continue;
    for (const [year, annualPoint] of annualMap.entries()) {
      const fiscalYear = Number(annualPoint.year || annualPoint.fy || year);
      const q4Key = `${fiscalYear}Q4`;
      const existing = quarterMap.get(q4Key);
      if (existing && Number.isFinite(Number(existing.value))) continue;
      if (!canDeriveUsFiscalQ4(annualPoint)) continue;
      const q1 = quarterMap.get(`${fiscalYear}Q1`);
      const q2 = quarterMap.get(`${fiscalYear}Q2`);
      const q3 = quarterMap.get(`${fiscalYear}Q3`);
      const quarters = [q1, q2, q3];
      const sameConcept = quarters.every((point) => point?.concept === annualPoint.concept);
      const hasValues = quarters.every((point) => Number.isFinite(Number(point?.value)));
      if (!sameConcept || !hasValues) continue;
      const value = Number(annualPoint.value) - quarters.reduce((sum, point) => sum + Number(point.value), 0);
      const q3Date = parseDate(q3.date);
      quarterMap.set(q4Key, {
        year: fiscalYear,
        quarter: 4,
        periodLabel: q4Key,
        date: annualPoint.date,
        start: q3Date ? toDateOnly(addDays(q3Date, 1)) : "",
        value,
        concept: annualPoint.concept,
        filed: annualPoint.filed || "",
        frame: annualPoint.frame || "",
        form: annualPoint.form || "10-K",
        fy: annualPoint.fy || fiscalYear,
        fp: "Q4",
        derived: true,
        derivation: "FY - Q1 - Q2 - Q3"
      });
    }
  }
  return quarterlyMaps;
}


module.exports = {
  US_FINANCIAL_CONCEPTS,
  US_Q4_DERIVED_FLOW_KEYS,
  unitFactsForConcept,
  unitFactsForAnyNamespace,
  normalizeFiscalYearEnd,
  inferUsFiscalYearEnd,
  inferUsFiscalPeriodFromEnd,
  usQuarterFramePeriod,
  usQuarterlyFactPeriod,
  pickUsAnnualFacts,
  pickUsQuarterlyFacts,
  setPreferredFinancialPoint,
  derivedFinancialPoint,
  fillDerivedUsLiabilities,
  pickUsYtdFlowFacts,
  deriveUsQuarterlyFlowFactsFromYtd,
  mergeDerivedQuarterlyFacts,
  canDeriveUsFiscalQ4,
  deriveUsQ4FlowFacts
};
