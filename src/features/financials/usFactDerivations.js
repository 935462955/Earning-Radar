const { toDateOnly, parseDate, addDays, daysBetween } = require("../../core/date");
const {
  US_Q4_DERIVED_FLOW_KEYS,
  unitFactsForConcept,
  inferUsFiscalPeriodFromEnd,
  usQuarterFramePeriod,
  setPreferredFinancialPoint
} = require("./usFactBase");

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
  derivedFinancialPoint,
  fillDerivedUsLiabilities,
  pickUsYtdFlowFacts,
  deriveUsQuarterlyFlowFactsFromYtd,
  mergeDerivedQuarterlyFacts,
  canDeriveUsFiscalQ4,
  deriveUsQ4FlowFacts
};
