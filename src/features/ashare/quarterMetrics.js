const { fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { mapLimit } = require("../../core/async");
const { ashareDate } = require("../../core/date");
const { formatNumber } = require("../../core/format");
const { growth } = require("../ranking/scoring");
const { isAshareRow } = require("./filters");
const { ashareForecastReportDate } = require("./reporting");

function priorAshareReportDate(reportDate) {
  const value = ashareDate(reportDate);
  if (!value) return "";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return "";
  return `${year - 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

async function fetchAshareCashFlowMap(reportDate, force = false) {
  if (!reportDate) return new Map();
  const rows = await fetchEastmoneyPaged(
    "RPT_DMSK_FN_CASHFLOW",
    {
      pageSize: "500",
      sortColumns: "NOTICE_DATE,SECURITY_CODE",
      sortTypes: "-1,1",
      columns:
        "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,NOTICE_DATE,NETCASH_OPERATE",
      filter: `(REPORT_DATE='${reportDate}')`
    },
    force
  );
  const output = new Map();
  for (const row of rows) {
    if (!/\.(SH|SZ|BJ)$/.test(row.SECUCODE || "")) continue;
    const code = String(row.SECURITY_CODE || "").slice(0, 6);
    if (!code) continue;
    output.set(code, {
      value: Number(row.NETCASH_OPERATE),
      reportDate: ashareDate(row.REPORT_DATE),
      filingDate: ashareDate(row.NOTICE_DATE)
    });
  }
  return output;
}

async function buildAshareCashFlowLookups(rows = [], options = {}, force = false) {
  if (!options.includeCashFlow) return { current: new Map(), prior: new Map() };
  const reportDates = [
    ...new Set(rows.map((row) => ashareDate(row.REPORTDATE || row.REPORT_DATE)).filter(Boolean))
  ].sort();
  const currentEntries = await mapLimit(reportDates, 3, async (reportDate) => [
    reportDate,
    await fetchAshareCashFlowMap(reportDate, force)
  ]);
  const priorDates = [...new Set(reportDates.map(priorAshareReportDate).filter(Boolean))].sort();
  const priorEntries = await mapLimit(priorDates, 3, async (reportDate) => [
    reportDate,
    await fetchAshareCashFlowMap(reportDate, force)
  ]);
  return {
    current: new Map(currentEntries.filter((entry) => !entry?.error)),
    prior: new Map(priorEntries.filter((entry) => !entry?.error))
  };
}

function ashareCashFlowMetricForRow(row, lookups) {
  const code = String(row.SECURITY_CODE || "").slice(0, 6);
  const reportDate = ashareDate(row.REPORTDATE || row.REPORT_DATE);
  return ashareCashFlowMetric(
    code,
    lookups.current?.get(reportDate),
    lookups.prior?.get(priorAshareReportDate(reportDate)),
    row
  );
}

function ashareCashFlowMetric(code, currentMap, priorMap, row) {
  const current = currentMap?.get(code);
  const prior = priorMap?.get(code);
  const metricGrowth = growth(
    Number.isFinite(current?.value) ? { val: current.value } : null,
    Number.isFinite(prior?.value) ? { val: prior.value } : null
  );
  return {
    current: current?.value,
    currentDisplay: Number.isFinite(current?.value) ? formatNumber(current.value) : row.MGJYXJJE ?? "",
    prior: prior?.value,
    priorDisplay: Number.isFinite(prior?.value) ? formatNumber(prior.value) : "",
    growthPct: metricGrowth.pct,
    turnaround: metricGrowth.turnaround
  };
}

function ashareNetIncomeLookupDatesForQoq(reportDate) {
  const value = ashareDate(reportDate);
  const year = Number(value.slice(0, 4));
  if (!year) return [];
  if (value.endsWith("-03-31")) return [`${year - 1}-12-31`, `${year - 1}-09-30`];
  if (value.endsWith("-06-30")) return [`${year}-03-31`];
  if (value.endsWith("-09-30")) return [`${year}-06-30`, `${year}-03-31`];
  if (value.endsWith("-12-31")) return [`${year}-09-30`, `${year}-06-30`];
  return [];
}

async function fetchAshareNetIncomeMap(reportDate, force = false) {
  if (!reportDate) return new Map();
  const rows = await fetchEastmoneyPaged(
    "RPT_LICO_FN_CPD",
    {
      pageSize: "500",
      sortColumns: "SECURITY_CODE",
      sortTypes: "1",
      columns: "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,REPORTDATE,NOTICE_DATE,PARENT_NETPROFIT",
      filter: `(REPORTDATE='${reportDate}')`
    },
    force
  );
  const output = new Map();
  for (const row of rows) {
    if (!isAshareRow(row)) continue;
    const code = String(row.SECURITY_CODE || "").slice(0, 6);
    const value = Number(row.PARENT_NETPROFIT);
    if (!code || !Number.isFinite(value)) continue;
    output.set(code, value);
  }
  return output;
}

async function buildAshareNetIncomeQoqLookups(candidates = [], force = false) {
  const dates = new Set();
  for (const candidate of candidates) {
    const reportDate =
      candidate.type === "forecast"
        ? ashareForecastReportDate(candidate.row)
        : ashareDate(candidate.row?.REPORTDATE || candidate.row?.REPORT_DATE);
    for (const date of ashareNetIncomeLookupDatesForQoq(reportDate)) dates.add(date);
  }
  const entries = await mapLimit([...dates].sort(), 3, async (reportDate) => [
    reportDate,
    await fetchAshareNetIncomeMap(reportDate, force)
  ]);
  return { byDate: new Map(entries.filter((entry) => !entry?.error)) };
}

function ashareNetIncomeLookupValue(lookups, code, reportDate) {
  return lookups?.byDate?.get(ashareDate(reportDate))?.get(String(code || "").slice(0, 6));
}

function ashareQuarterNetIncomeFromCumulative(code, reportDate, cumulativeValue, lookups) {
  const value = ashareDate(reportDate);
  const year = Number(value.slice(0, 4));
  const current = Number(cumulativeValue);
  if (!year || !Number.isFinite(current)) return null;
  if (value.endsWith("-03-31")) return current;
  if (value.endsWith("-06-30")) {
    const q1 = ashareNetIncomeLookupValue(lookups, code, `${year}-03-31`);
    return Number.isFinite(q1) ? current - q1 : null;
  }
  if (value.endsWith("-09-30")) {
    const h1 = ashareNetIncomeLookupValue(lookups, code, `${year}-06-30`);
    return Number.isFinite(h1) ? current - h1 : null;
  }
  if (value.endsWith("-12-31")) {
    const q3 = ashareNetIncomeLookupValue(lookups, code, `${year}-09-30`);
    return Number.isFinite(q3) ? current - q3 : null;
  }
  return null;
}

function asharePreviousQuarterNetIncome(code, reportDate, lookups) {
  const value = ashareDate(reportDate);
  const year = Number(value.slice(0, 4));
  if (!year) return null;
  if (value.endsWith("-03-31")) {
    const annual = ashareNetIncomeLookupValue(lookups, code, `${year - 1}-12-31`);
    const q3 = ashareNetIncomeLookupValue(lookups, code, `${year - 1}-09-30`);
    return Number.isFinite(annual) && Number.isFinite(q3) ? annual - q3 : null;
  }
  if (value.endsWith("-06-30")) {
    const q1 = ashareNetIncomeLookupValue(lookups, code, `${year}-03-31`);
    return Number.isFinite(q1) ? q1 : null;
  }
  if (value.endsWith("-09-30")) {
    const h1 = ashareNetIncomeLookupValue(lookups, code, `${year}-06-30`);
    const q1 = ashareNetIncomeLookupValue(lookups, code, `${year}-03-31`);
    return Number.isFinite(h1) && Number.isFinite(q1) ? h1 - q1 : null;
  }
  if (value.endsWith("-12-31")) {
    const q3 = ashareNetIncomeLookupValue(lookups, code, `${year}-09-30`);
    const h1 = ashareNetIncomeLookupValue(lookups, code, `${year}-06-30`);
    return Number.isFinite(q3) && Number.isFinite(h1) ? q3 - h1 : null;
  }
  return null;
}

function ashareNetIncomeQoqMetric(code, reportDate, cumulativeValue, lookups, directQoqPct = null) {
  const direct = Number(directQoqPct);
  if (directQoqPct != null && Number.isFinite(direct)) {
    return {
      growthPct: direct / 100,
      turnaround: false,
      source: "东方财富 SJLHZ"
    };
  }
  const currentQuarter = ashareQuarterNetIncomeFromCumulative(code, reportDate, cumulativeValue, lookups);
  const previousQuarter = asharePreviousQuarterNetIncome(code, reportDate, lookups);
  const qoqGrowth = growth(
    Number.isFinite(currentQuarter) ? { val: currentQuarter } : null,
    Number.isFinite(previousQuarter) ? { val: previousQuarter } : null
  );
  return {
    growthPct: qoqGrowth.pct,
    turnaround: qoqGrowth.turnaround,
    currentQuarter,
    previousQuarter,
    source: "累计净利拆单季估算"
  };
}

module.exports = {
  priorAshareReportDate,
  fetchAshareCashFlowMap,
  buildAshareCashFlowLookups,
  ashareCashFlowMetricForRow,
  ashareCashFlowMetric,
  ashareNetIncomeLookupDatesForQoq,
  fetchAshareNetIncomeMap,
  buildAshareNetIncomeQoqLookups,
  ashareNetIncomeLookupValue,
  ashareQuarterNetIncomeFromCumulative,
  asharePreviousQuarterNetIncome,
  ashareNetIncomeQoqMetric
};
