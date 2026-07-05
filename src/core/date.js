const DAY_MS = 24 * 60 * 60 * 1000;

function toDateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function toChinaDateOnly(date = new Date()) {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function parseDate(value) {
  if (!value) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) ? null : new Date(time);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function dateRange(start, end) {
  const days = [];
  const startDate = parseDate(start);
  const endDate = parseDate(end);
  if (!startDate || !endDate) return days;
  for (let day = startDate; day <= endDate; day = addDays(day, 1)) {
    days.push(toDateOnly(day));
  }
  return days;
}

function daysBetween(start, end) {
  const a = parseDate(start);
  const b = parseDate(end);
  if (!a || !b) return null;
  return Math.round((b - a) / DAY_MS) + 1;
}

function latestDate(values = []) {
  return values
    .filter(Boolean)
    .sort((a, b) => String(b).localeCompare(String(a)))[0] || "";
}

function ashareDate(value) {
  return String(value || "").slice(0, 10);
}

module.exports = {
  toDateOnly,
  toChinaDateOnly,
  parseDate,
  addDays,
  dateRange,
  daysBetween,
  latestDate,
  ashareDate
};
