const { TEXT_TTL } = require("../../config/serviceSettings");
const { cachedSecJson, cachedSecText } = require("../../clients/sec");
const { decodeHtmlEntities, textFromHtmlFragment } = require("../../core/htmlText");
const { growth, margin } = require("../ranking/scoring");
const { parseUsLongDate, addYearsToDateString } = require("./dates");
const {
  rowNumberTokenToValue,
  numericValuesFromRow,
  numericValuesAfterLabel,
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

function releaseMetricFromValues(
  values,
  filing,
  reportDate,
  priorReportDate,
  concept,
  scale = 1000000,
  indexes = { current: 0, prior: values.length >= 3 ? 2 : values.length >= 2 ? 1 : null }
) {
  if (!values.length) {
    return { concept, current: null, prior: null, growth: { pct: null, turnaround: false } };
  }
  const currentValue = values[indexes.current];
  const priorValue = indexes.prior == null ? null : values[indexes.prior];
  const current = releaseFact(currentValue * scale, filing, reportDate, concept);
  const prior = Number.isFinite(priorValue)
    ? releaseFact(priorValue * scale, filing, priorReportDate, concept)
    : null;
  return {
    concept,
    current,
    prior,
    growth: growth(current, prior)
  };
}

function releaseColumnIndexes(plain) {
  const comparableHeader = String(plain || "").match(
    /Three months ended\s+Six months ended[\s\S]{0,300}?(20\d{2})\s+(20\d{2})\s+(20\d{2})\s+(20\d{2})/i
  );
  if (
    comparableHeader &&
    comparableHeader[1] === comparableHeader[3] &&
    comparableHeader[2] === comparableHeader[4] &&
    Number(comparableHeader[2]) === Number(comparableHeader[1]) + 1
  ) {
    return { current: 1, prior: 0 };
  }
  if (
    /Six Months Ended[^\n]{0,120}Second Quarter\s+20\d{2}\s+First Quarter\s+20\d{2}[^\n]{0,160}Second Quarter\s+20\d{2}/i.test(
      plain
    )
  ) {
    return { current: 2, prior: 6 };
  }
  if (
    /Second Quarter\s+20\d{2}\s+First Quarter\s+20\d{2}\s+Fourth Quarter\s+20\d{2}\s+Third Quarter\s+20\d{2}\s+Second Quarter\s+20\d{2}/i.test(
      plain
    )
  ) {
    return { current: 0, prior: 4 };
  }
  if (/\b[1-4]Q\d{2}\s+[1-4]Q\d{2}\s+[1-4]Q\d{2}\s+[1-4]Q\d{2}\s+[1-4]Q\d{2}\b/i.test(plain)) {
    return { current: 0, prior: 4 };
  }
  if (/\b[1-4]Q\d{2}\s+[1-4]Q\d{2}\s+[1-4]Q\d{2}\b/i.test(plain)) {
    return { current: 0, prior: 2 };
  }
  if (/\bQ[1-4]\s+20\d{2}\s+Q[1-4]\s+20\d{2}\b/i.test(plain)) {
    return { current: 1, prior: null };
  }
  return null;
}

function quarterLabels(text) {
  return [...String(text || "").matchAll(/\b(?:([1-4])Q(\d{2,4})|Q([1-4])\s*(\d{2,4}))\b/gi)].map(
    (match) => {
      const quarter = Number(match[1] || match[3]);
      const rawYear = Number(match[2] || match[4]);
      return {
        quarter,
        year: rawYear < 100 ? 2000 + rawYear : rawYear
      };
    }
  );
}

function releaseColumnIndexesForRow(rows, row, plain) {
  const rowIndex = rows.indexOf(row);
  if (rowIndex >= 0) {
    for (let index = rowIndex - 1; index >= Math.max(0, rowIndex - 16); index -= 1) {
      const labels = quarterLabels(rows[index].cells?.join(" ") || rows[index].text);
      if (labels.length < 2) continue;
      const current = labels[0];
      const prior = labels.findIndex(
        (label, labelIndex) =>
          labelIndex > 0 &&
          label.quarter === current.quarter &&
          label.year === current.year - 1
      );
      if (prior > 0) return { current: 0, prior };
    }
  }
  return releaseColumnIndexes(plain);
}

function findMetricRow(rows, patterns) {
  for (const pattern of patterns) {
    const row = findFinancialRow(rows, pattern);
    if (row) return row;
  }
  return "";
}

function metricValues(rows, plain, tablePatterns, textPattern) {
  const row = findMetricRow(rows, tablePatterns);
  const tableValues = numericValuesFromRow(row);
  return tableValues.length
    ? { values: tableValues, row }
    : { values: numericValuesAfterLabel(plain, textPattern), row: null };
}

function releaseValueScale(plain) {
  if (/\(\s*\$\s+in\s+millions/i.test(plain)) return 1000000;
  return /\(\s*\$\s+in\s+billions/i.test(plain) ? 1000000000 : 1000000;
}

function releaseReportDateFromText(text) {
  const dates = [
    ...String(text || "").matchAll(
      /(?:quarter|period|three(?:\s+and\s+six)?\s+months)[^.]{0,160}?ended\s+([A-Z][a-z]+\s+\d{1,2},\s*20\d{2})/gi
    )
  ]
    .map((match) => parseUsLongDate(match[1]))
    .filter(Boolean)
    .sort();
  return dates.at(-1) || null;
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
  if (!/results for|financial results|quarterly financial results|earnings results|reports?[^.]{0,80}(?:results|earnings|net income)|revenue of \$/i.test(plain)) {
    return null;
  }
  const reportDate =
    releaseReportDateFromText(plain) ||
    filing.reportDate ||
    filing.filingDate ||
    "";
  const priorReportDate = addYearsToDateString(reportDate, -1);
  const rows = htmlTableRows(html);
  const valueScale = releaseValueScale(plain);
  const revenueSource = metricValues(
    rows,
    plain,
    [
      /^Total net revenue - reported\b/i,
      /^Total net revenues\b/i,
      /^Total revenues?, net of interest expense\b/i,
      /^Total revenue\b/i,
      /^Net revenue - reported\b/i,
      /^Revenue\b/i,
      /^Total net sales\b/i
    ],
    /\b(?:Total revenue, net of interest expense|Total net revenues|Net revenue - reported|Total net sales)\b/i
  );
  const grossProfitSource = metricValues(rows, plain, [/^Gross profit\b/i], /\bGross profit\b/i);
  const operatingIncomeSource = metricValues(
    rows,
    plain,
    [/^Operating income\b/i, /^Income from operations\b/i],
    /\bIncome from operations\b/i
  );
  const netIncomeSource = metricValues(
    rows,
    plain,
    [
      /^Net earnings to common\b/i,
      /^Wells Fargo net income applicable to common stock\b/i,
      /^Net income applicable to common shareholders\b/i,
      /^Citigroup[’']s net income(?: \(loss\))?\b/i,
      /^Wells Fargo net income\b/i,
      /^Net earnings\b/i,
      /^Net income(?! before| attributable to non-controlling)\b/i
    ],
    /\b(?:Citigroup[’']s net income(?: \(loss\))?|Wells Fargo net income|Net earnings|Net income)\b/i
  );
  const epsSource = metricValues(
    rows,
    plain,
    [/^Diluted (?:earnings|income|net income) per (?:common share|share|ordinary share)\b/i],
    /\bDiluted net income per ordinary share\b/i
  );
  const cashFlowMetric = releaseMetricFromBillionMention(
    plain,
    /Operating cash flow of \$([\d,.]+)\s*billion(?:\s+versus\s+\$([\d,.]+)\s*billion[^.]{0,160}?\$([\d,.]+)\s*billion)?/i,
    filing,
    reportDate,
    priorReportDate,
    "EarningsReleaseOperatingCashFlow"
  );
  const rawMetrics = {
    revenue: releaseMetricFromValues(revenueSource.values, filing, reportDate, priorReportDate, "EarningsReleaseRevenue", valueScale, releaseColumnIndexesForRow(rows, revenueSource.row, plain) || undefined),
    netIncome: releaseMetricFromValues(netIncomeSource.values, filing, reportDate, priorReportDate, "EarningsReleaseNetIncome", valueScale, releaseColumnIndexesForRow(rows, netIncomeSource.row, plain) || undefined),
    grossProfit: releaseMetricFromValues(grossProfitSource.values, filing, reportDate, priorReportDate, "EarningsReleaseGrossProfit", valueScale, releaseColumnIndexesForRow(rows, grossProfitSource.row, plain) || undefined),
    operatingIncome: releaseMetricFromValues(operatingIncomeSource.values, filing, reportDate, priorReportDate, "EarningsReleaseOperatingIncome", valueScale, releaseColumnIndexesForRow(rows, operatingIncomeSource.row, plain) || undefined),
    operatingCashFlow: cashFlowMetric,
    epsDiluted: releaseMetricFromValues(epsSource.values, filing, reportDate, priorReportDate, "EarningsReleaseDilutedEPS", 1, releaseColumnIndexesForRow(rows, epsSource.row, plain) || undefined)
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
    if (!/(ex-?99|ex(?:hibit)?[-_]?99|\b99[._-]?[12]\b|pressrelease|press-release|earnings|results)/i.test(`${href} ${label}`)) continue;
    const url = secFilingUrl(cik, filing.accessionNumber, href);
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls.slice(0, 3);
}

function releaseExhibitUrlsFromIndex(cik, filing, indexPayload) {
  const items = indexPayload?.directory?.item || [];
  const candidates = items
    .map((item) => String(item?.name || ""))
    .filter((name) => /\.html?$/i.test(name))
    .filter((name) =>
      /(?:press.?release|financial.?statements?|earnings|results|ex(?:hibit)?[-_]?99)/i.test(name)
    )
    .map((name) => ({
      name,
      priority: /financial.?statements?/i.test(name)
        ? 3
        : /press.?release/i.test(name)
          ? 2
          : 1
    }))
    .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
  return candidates.slice(0, 6).map((item) => secFilingUrl(cik, filing.accessionNumber, item.name));
}

function filingIndexUrl(cik, filing) {
  return secFilingUrl(cik, filing.accessionNumber, "index.json");
}

function parsedReleaseQuality(parsed) {
  if (!parsed?.rawMetrics) return -1;
  const metrics = ["revenue", "netIncome", "grossProfit", "operatingIncome", "epsDiluted"];
  return metrics.reduce((score, key) => {
    const metric = parsed.rawMetrics[key];
    return score + (metric?.current ? 1 : 0) + (metric?.prior ? 3 : 0);
  }, 0);
}

async function parseEarningsReleaseFiling(cik, filing, force = false) {
  if (!filing?.primaryDocument || !filing?.accessionNumber) return null;
  const primaryUrl = secFilingUrl(cik, filing.accessionNumber, filing.primaryDocument);
  const primaryHtml = await cachedSecText(primaryUrl, force, TEXT_TTL);
  const parsingFiling = {
    ...filing,
    reportDate: releaseReportDateFromText(textFromHtmlFragment(primaryHtml)) || filing.reportDate
  };
  let indexUrls = [];
  try {
    const indexPayload = await cachedSecJson(filingIndexUrl(cik, filing), force, TEXT_TTL);
    indexUrls = releaseExhibitUrlsFromIndex(cik, filing, indexPayload);
  } catch {
    // The primary filing and directly linked exhibits remain usable if the directory index fails.
  }
  const urls = [primaryUrl, ...releaseExhibitUrls(cik, filing, primaryHtml), ...indexUrls];
  const seen = new Set();
  let best = null;
  for (const url of urls) {
    if (seen.has(url)) continue;
    seen.add(url);
    const html = url === primaryUrl ? primaryHtml : await cachedSecText(url, force, TEXT_TTL);
    const parsed = extractEarningsReleaseMetricsFromHtml(html, parsingFiling);
    if (!parsed) continue;
    const primaryDocument = decodeURIComponent(url.split("/").pop() || filing.primaryDocument);
    const result = {
      ...parsed,
      filing: {
        ...filing,
        primaryDocument,
        reportDate: parsed.reportDate || filing.reportDate,
        sourcePrimaryDocument: filing.primaryDocument,
        sourceUrl: url
      }
    };
    if (parsedReleaseQuality(result) > parsedReleaseQuality(best)) best = result;
  }
  return best;
}

module.exports = {
  releaseFact,
  releaseMetricFromValues,
  releaseMetricFromBillionMention,
  releaseColumnIndexes,
  releaseColumnIndexesForRow,
  releaseReportDateFromText,
  extractEarningsReleaseMetricsFromHtml,
  releaseExhibitUrls,
  releaseExhibitUrlsFromIndex,
  parsedReleaseQuality,
  parseEarningsReleaseFiling
};
