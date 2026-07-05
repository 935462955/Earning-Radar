const { TEXT_TTL } = require("../../config/serviceSettings");
const { cachedSecText } = require("../../clients/sec");
const { decodeHtmlEntities, textFromHtmlFragment } = require("../../core/htmlText");
const { growth, margin } = require("../ranking/scoring");
const { parseUsLongDate, addYearsToDateString } = require("./dates");
const {
  rowNumberTokenToValue,
  numericValuesFromRow,
  htmlTableRows,
  findFinancialRow
} = require("./releaseTables");
const { secFilingUrl } = require("./market");

function releaseFact(value, filing, reportDate, concept) {
  if (!Number.isFinite(value)) return null;
  return {
    val: value,
    start: "",
    end: reportDate || filing.reportDate || "",
    filed: filing.filingDate || "",
    form: filing.form || "8-K",
    accn: filing.accessionNumber || "",
    frame: "earnings-release",
    concept
  };
}

function releaseMetricFromValues(values, filing, reportDate, priorReportDate, concept, scale = 1000000) {
  if (!values.length) {
    return { concept, current: null, prior: null, growth: { pct: null, turnaround: false } };
  }
  const current = releaseFact(values[0] * scale, filing, reportDate, concept);
  const prior = values.length >= 3
    ? releaseFact(values[2] * scale, filing, priorReportDate, concept)
    : null;
  return {
    concept,
    current,
    prior,
    growth: growth(current, prior)
  };
}

function releaseMetricFromBillionMention(text, pattern, filing, reportDate, priorReportDate, concept) {
  const match = String(text || "").match(pattern);
  if (!match) {
    return { concept, current: null, prior: null, growth: { pct: null, turnaround: false } };
  }
  const current = releaseFact(rowNumberTokenToValue(match[1], 1000000000), filing, reportDate, concept);
  const prior = match[3]
    ? releaseFact(rowNumberTokenToValue(match[3], 1000000000), filing, priorReportDate, concept)
    : null;
  return {
    concept,
    current,
    prior,
    growth: growth(current, prior)
  };
}

function extractEarningsReleaseMetricsFromHtml(html, filing) {
  const plain = textFromHtmlFragment(html);
  if (!/results for|financial results|quarterly financial results|reports record results|revenue of \$/i.test(plain)) {
    return null;
  }
  const reportDate =
    parseUsLongDate(plain.match(/quarter[^.]{0,120}?ended\s+([A-Z][a-z]+\s+\d{1,2},\s*20\d{2})/i)?.[1]) ||
    filing.reportDate ||
    filing.filingDate ||
    "";
  const priorReportDate = addYearsToDateString(reportDate, -1);
  const rows = htmlTableRows(html);
  const revenueRow = findFinancialRow(rows, /^Revenue\b/i);
  const grossProfitRow = findFinancialRow(rows, /^Gross margin\b/i);
  const operatingIncomeRow = findFinancialRow(rows, /^Operating income\b/i);
  const netIncomeRow = findFinancialRow(rows, /^Net income\b/i);
  const epsRow = findFinancialRow(rows, /^Diluted (?:earnings|income) per share\b/i);
  const cashFlowMetric = releaseMetricFromBillionMention(
    plain,
    /Operating cash flow of \$([\d,.]+)\s*billion(?:\s+versus\s+\$([\d,.]+)\s*billion[^.]{0,160}?\$([\d,.]+)\s*billion)?/i,
    filing,
    reportDate,
    priorReportDate,
    "EarningsReleaseOperatingCashFlow"
  );
  const rawMetrics = {
    revenue: releaseMetricFromValues(numericValuesFromRow(revenueRow), filing, reportDate, priorReportDate, "EarningsReleaseRevenue"),
    netIncome: releaseMetricFromValues(numericValuesFromRow(netIncomeRow), filing, reportDate, priorReportDate, "EarningsReleaseNetIncome"),
    grossProfit: releaseMetricFromValues(numericValuesFromRow(grossProfitRow), filing, reportDate, priorReportDate, "EarningsReleaseGrossProfit"),
    operatingIncome: releaseMetricFromValues(numericValuesFromRow(operatingIncomeRow), filing, reportDate, priorReportDate, "EarningsReleaseOperatingIncome"),
    operatingCashFlow: cashFlowMetric,
    epsDiluted: releaseMetricFromValues(numericValuesFromRow(epsRow), filing, reportDate, priorReportDate, "EarningsReleaseDilutedEPS", 1)
  };
  const hasCoreMetrics = rawMetrics.revenue.current || rawMetrics.netIncome.current;
  if (!hasCoreMetrics) return null;
  const grossMargin = margin(rawMetrics.grossProfit.current, rawMetrics.revenue.current);
  const grossMarginPrior = margin(rawMetrics.grossProfit.prior, rawMetrics.revenue.prior);
  const operatingMargin = margin(rawMetrics.operatingIncome.current, rawMetrics.revenue.current);
  const operatingMarginPrior = margin(rawMetrics.operatingIncome.prior, rawMetrics.revenue.prior);
  return {
    rawMetrics: {
      ...rawMetrics,
      grossMargin,
      grossMarginPrior,
      grossMarginDelta:
        grossMargin != null && grossMarginPrior != null ? grossMargin - grossMarginPrior : null,
      operatingMargin,
      operatingMarginPrior,
      operatingMarginDelta:
        operatingMargin != null && operatingMarginPrior != null
          ? operatingMargin - operatingMarginPrior
          : null
    },
    reportDate,
    priorReportDate
  };
}

function releaseExhibitUrls(cik, filing, html) {
  const urls = [];
  const seen = new Set();
  for (const match of String(html || "").matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeHtmlEntities(match[1]);
    const label = textFromHtmlFragment(match[2]);
    if (!/(ex-?99|ex991|pressrelease|press-release|earnings|results)/i.test(`${href} ${label}`)) continue;
    const url = secFilingUrl(cik, filing.accessionNumber, href);
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls.slice(0, 3);
}

async function parseEarningsReleaseFiling(cik, filing, force = false) {
  if (!filing?.primaryDocument || !filing?.accessionNumber) return null;
  const primaryUrl = secFilingUrl(cik, filing.accessionNumber, filing.primaryDocument);
  const primaryHtml = await cachedSecText(primaryUrl, force, TEXT_TTL);
  const urls = [primaryUrl, ...releaseExhibitUrls(cik, filing, primaryHtml)];
  const seen = new Set();
  for (const url of urls) {
    if (seen.has(url)) continue;
    seen.add(url);
    const html = url === primaryUrl ? primaryHtml : await cachedSecText(url, force, TEXT_TTL);
    const parsed = extractEarningsReleaseMetricsFromHtml(html, filing);
    if (!parsed) continue;
    const primaryDocument = decodeURIComponent(url.split("/").pop() || filing.primaryDocument);
    return {
      ...parsed,
      filing: {
        ...filing,
        primaryDocument,
        reportDate: parsed.reportDate || filing.reportDate,
        sourcePrimaryDocument: filing.primaryDocument,
        sourceUrl: url
      }
    };
  }
  return null;
}

module.exports = {
  releaseFact,
  releaseMetricFromValues,
  releaseMetricFromBillionMention,
  extractEarningsReleaseMetricsFromHtml,
  releaseExhibitUrls,
  parseEarningsReleaseFiling
};
