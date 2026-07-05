const RESULT_FORMS = new Set(["10-Q", "10-K", "20-F", "40-F"]);
const EARNINGS_RELEASE_FORMS = new Set(["8-K", "6-K"]);
const TEXT_FORMS = new Set([
  "10-Q",
  "10-K",
  "20-F",
  "40-F",
  "8-K",
  "6-K",
  "S-1",
  "S-1/A",
  "F-1",
  "F-1/A",
  "424B4",
  "424B5"
]);

function zipFilings(recent) {
  if (!recent?.form) return [];
  return recent.form.map((form, index) => ({
    form,
    filingDate: recent.filingDate?.[index] || "",
    reportDate: recent.reportDate?.[index] || "",
    accessionNumber: recent.accessionNumber?.[index] || "",
    primaryDocument: recent.primaryDocument?.[index] || "",
    primaryDocDescription: recent.primaryDocDescription?.[index] || ""
  }));
}

function inDateRange(value, start, end) {
  if (!value) return false;
  return value >= start && value <= end;
}

function latestRankingFiling(filings, range) {
  return filings.find(
    (filing) =>
      RESULT_FORMS.has(filing.form) && inDateRange(filing.filingDate, range.start, range.today)
  );
}

function latestEarningsReleaseFilings(filings, range) {
  return filings
    .filter((filing) => EARNINGS_RELEASE_FORMS.has(filing.form))
    .filter((filing) => inDateRange(filing.filingDate, range.start, range.today))
    .slice(0, 6);
}

function latestFormalFilingAfter(filings = [], releaseFiling, range) {
  if (!releaseFiling?.filingDate) return null;
  return (
    filings
      .filter((filing) => RESULT_FORMS.has(filing.form))
      .filter((filing) => inDateRange(filing.filingDate, range.start, range.today))
      .filter((filing) => String(filing.filingDate || "") >= String(releaseFiling.filingDate || ""))
      .filter((filing) => filing.primaryDocument && filing.accessionNumber)
      .sort((a, b) => String(b.filingDate || "").localeCompare(String(a.filingDate || "")))[0] || null
  );
}

function latestFilingByForms(filings = [], forms = [], options = {}) {
  const formSet = new Set(forms);
  return filings
    .filter((filing) => formSet.has(filing.form))
    .filter((filing) => !options.since || String(filing.filingDate || "") >= options.since)
    .filter((filing) => filing.primaryDocument && filing.accessionNumber)
    .sort((a, b) => String(b.filingDate || "").localeCompare(String(a.filingDate || "")))[0] || null;
}

function findFilingForAccessions(filings, accessions, range) {
  const set = new Set(accessions);
  return (
    filings.find(
      (filing) =>
        set.has(filing.accessionNumber) &&
        inDateRange(filing.filingDate, range.start, range.today)
    ) ||
    latestRankingFiling(filings, range) ||
    null
  );
}

module.exports = {
  RESULT_FORMS,
  EARNINGS_RELEASE_FORMS,
  TEXT_FORMS,
  zipFilings,
  inDateRange,
  latestRankingFiling,
  latestEarningsReleaseFilings,
  latestFormalFilingAfter,
  latestFilingByForms,
  findFilingForAccessions
};
