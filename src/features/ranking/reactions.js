const { mapLimit } = require("../../core/async");
const { parseDate, toDateOnly, addDays } = require("../../core/date");
const { emitProgress } = require("../../core/progress");
const { ashareSecucodeFromCode } = require("../ashare/market");
const { fetchAshareHistoricalPriceData } = require("../ashare/prices");
const { fetchNasdaqHistoricalPrices } = require("../us/prices");
const { fetchHkHistoricalPriceData } = require("../hk/prices");
const { buildAnnouncementPreview } = require("./reactionPreview");
const { buildAnnouncementReaction } = require("./reactionWindow");

async function fetchAnnouncementReaction(row, market, force = false) {
  const eventDate = row?.filing?.filingDate || "";
  if (!eventDate) {
    return buildAnnouncementReaction("", [], market === "cn" ? "东方财富日 K" : market === "hk" ? "东方财富港股日 K" : "Nasdaq historical");
  }
  const event = parseDate(eventDate);
  if (!event) {
    return buildAnnouncementReaction("", [], market === "cn" ? "东方财富日 K" : market === "hk" ? "东方财富港股日 K" : "Nasdaq historical");
  }
  const fromDate = toDateOnly(addDays(event, -140));
  const endByEvent = toDateOnly(addDays(event, 60));
  const today = toDateOnly(new Date());
  const toDate = endByEvent < today ? endByEvent : today;
  if (toDate < fromDate) {
    return buildAnnouncementReaction(eventDate, [], market === "cn" ? "东方财富日 K" : "Nasdaq historical");
  }
  const priceData = market === "cn"
    ? await fetchAshareHistoricalPriceData(ashareSecucodeFromCode(row.symbol), fromDate, toDate, force)
    : market === "hk"
      ? await fetchHkHistoricalPriceData(row.symbol, fromDate, toDate, force)
      : {
          prices: await fetchNasdaqHistoricalPrices(row.symbol, fromDate, toDate, force),
          source: "Nasdaq historical daily close"
        };
  return buildAnnouncementReaction(
    eventDate,
    priceData.prices,
    priceData.source,
    { baseMode: row?.filing?.disclosureTiming?.baseMode || "event-close" }
  );
}

async function attachAnnouncementReactions(rows, market, force = false, progress = null) {
  if (!rows?.length) return;
  emitProgress(progress, "price-reaction", `计算财报公告后股价验证：${rows.length} 家`, {
    market,
    rows: rows.length
  });
  let done = 0;
  await mapLimit(rows, 4, async (row) => {
    try {
      row.announcementReaction = await fetchAnnouncementReaction(row, market, force);
      row.announcementPreview = buildAnnouncementPreview(row, row.announcementReaction);
    } catch (error) {
      row.announcementReaction = {
        eventDate: row?.filing?.filingDate || "",
        status: "error",
        conclusion: "行情获取失败",
        note: error.message,
        source: market === "cn" ? "东方财富日 K 收盘价" : market === "hk" ? "东方财富港股日 K 收盘价" : "Nasdaq historical daily close"
      };
      row.announcementPreview = buildAnnouncementPreview(row, row.announcementReaction);
    } finally {
      done += 1;
      if (done === 1 || done % 50 === 0 || done === rows.length) {
        emitProgress(progress, "price-reaction", `公告后验证 ${done}/${rows.length} 家`, {
          market,
          done,
          total: rows.length
        });
      }
    }
  });
}

module.exports = {
  buildAnnouncementReaction,
  buildAnnouncementPreview,
  fetchAnnouncementReaction,
  attachAnnouncementReactions
};
