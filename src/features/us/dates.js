const { parseDate, toDateOnly } = require("../../core/date");

function monthNameToNumber(month) {
  const key = String(month || "").slice(0, 3).toLowerCase();
  return {
    jan: "01",
    feb: "02",
    mar: "03",
    apr: "04",
    may: "05",
    jun: "06",
    jul: "07",
    aug: "08",
    sep: "09",
    oct: "10",
    nov: "11",
    dec: "12"
  }[key] || "";
}

function parseUsLongDate(text) {
  const match = String(text || "").match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(20\d{2})\b/i);
  if (!match) return "";
  const month = monthNameToNumber(match[1]);
  if (!month) return "";
  return `${match[3]}-${month}-${String(match[2]).padStart(2, "0")}`;
}

function addYearsToDateString(date, years) {
  const parsed = parseDate(date);
  if (!parsed) return "";
  parsed.setUTCFullYear(parsed.getUTCFullYear() + years);
  return toDateOnly(parsed);
}

module.exports = {
  monthNameToNumber,
  parseUsLongDate,
  addYearsToDateString
};
