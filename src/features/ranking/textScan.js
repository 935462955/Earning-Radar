const { TEXT_TTL, TEXT_SCAN_MIN_SCORE } = require("../../config/serviceSettings");
const { cachedSecText } = require("../../clients/sec");
const { stripHtml } = require("../../core/htmlText");
const { TEXT_FORMS, inDateRange } = require("../us/filings");
const { secFilingUrl } = require("../us/market");
const { findSignals, uniqueSignals } = require("./signals");

function docsToScan(cik, filings, rankingFiling, range) {
  const currentQuarterDocs = filings
    .filter((filing) => TEXT_FORMS.has(filing.form))
    .filter((filing) => inDateRange(filing.filingDate, range.start, range.today))
    .slice(0, 8);
  const selected = [rankingFiling, ...currentQuarterDocs]
    .filter(Boolean)
    .filter((doc) => doc.primaryDocument && doc.accessionNumber);
  const seen = new Set();
  return selected
    .filter((doc) => {
      const key = doc.accessionNumber;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3)
    .map((doc) => ({ ...doc, url: secFilingUrl(cik, doc.accessionNumber, doc.primaryDocument) }));
}

function shouldScanTextSignals(metricScore, metrics) {
  const revenueGrowth = metrics.revenue.growth.pct;
  const netIncomeGrowth = metrics.netIncome.growth.pct;
  const netIncomeTurnaround =
    metrics.netIncome.growth.turnaround && !metrics.netIncome.growth.turnaroundSuppressed;
  return (
    metricScore.score >= TEXT_SCAN_MIN_SCORE ||
    netIncomeTurnaround ||
    (Number.isFinite(revenueGrowth) && revenueGrowth >= 0.25) ||
    (Number.isFinite(netIncomeGrowth) && netIncomeGrowth >= 0.25)
  );
}

async function scanSignals(cik, filings, rankingFiling, range, force, diagnostics, symbol, options = {}) {
  const docs = docsToScan(cik, filings, rankingFiling, range);
  const allSignals = [];
  if (!docs.length && diagnostics) {
    diagnostics.textDocsMissing.push({
      symbol,
      cik,
      accessionNumber: rankingFiling?.accessionNumber || "",
      reason: "没有可扫描的 SEC 主文档"
    });
  }
  for (const doc of docs) {
    if (!doc.url) continue;
    try {
      const html = await cachedSecText(doc.url, force, TEXT_TTL);
      const text = stripHtml(html);
      allSignals.push(...findSignals(text, doc, options.customKeywordRules || []));
    } catch (error) {
      if (diagnostics) {
        diagnostics.textScanFailures.push({
          symbol,
          cik,
          form: doc.form,
          filingDate: doc.filingDate,
          accessionNumber: doc.accessionNumber,
          url: doc.url,
          error: error.message
        });
      }
    }
  }
  return uniqueSignals(allSignals);
}

module.exports = {
  docsToScan,
  shouldScanTextSignals,
  scanSignals
};
