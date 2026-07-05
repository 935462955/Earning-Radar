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

module.exports = {
  RESULT_FORMS,
  EARNINGS_RELEASE_FORMS,
  TEXT_FORMS,
  zipFilings,
  inDateRange
};
