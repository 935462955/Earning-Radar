const { toDateOnly, parseDate, addDays } = require("../../core/date");

function monthDays(month) {
  const [year, monthIndex] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, monthIndex - 1, 1));
  const days = [];
  for (let day = start; day.getUTCMonth() === monthIndex - 1; day = addDays(day, 1)) {
    days.push(toDateOnly(day));
  }
  return days;
}

function monthDateBounds(month) {
  const [year, monthIndex] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = toDateOnly(new Date(Date.UTC(year, monthIndex, 0)));
  const endPlusOne = toDateOnly(addDays(parseDate(end), 1));
  return { start, end, endPlusOne };
}

function addCalendarEvent(byDate, event, date = event?.date) {
  if (!date) return byDate;
  if (!byDate[date]) byDate[date] = [];
  byDate[date].push(event);
  return byDate;
}

function countCalendarEvents(byDate = {}) {
  return Object.values(byDate).reduce((sum, events) => sum + events.length, 0);
}

function emptyNextEarnings(source, note = "") {
  return {
    date: "",
    reportDate: "",
    label: "",
    source,
    status: "not-found",
    note
  };
}

function marketCapDisplayNumber(value) {
  return Number(String(value || "").replace(/[^0-9.-]/g, ""));
}

function compareEventsByMarketCapDesc(a, b) {
  return marketCapDisplayNumber(b.marketCap) - marketCapDisplayNumber(a.marketCap);
}

function sortCalendarEvents(byDate = {}, compareEvents = compareEventsByMarketCapDesc) {
  for (const events of Object.values(byDate)) {
    events.sort(compareEvents);
  }
  return byDate;
}

module.exports = {
  monthDays,
  monthDateBounds,
  addCalendarEvent,
  countCalendarEvents,
  emptyNextEarnings,
  marketCapDisplayNumber,
  compareEventsByMarketCapDesc,
  sortCalendarEvents
};
