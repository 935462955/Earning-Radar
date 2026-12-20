import { initRanking } from "./js/pages/ranking/page.js";
import { initCalendar } from "./js/pages/calendar/page.js";
import { initFinancials } from "./js/pages/financials/page.js";
import { initResearch } from "./js/pages/research/page.js";
import { initResearchHistory } from "./js/pages/researchHistory/page.js";
import { initWatchlist } from "./js/pages/watchlist/page.js";
import { initIndices } from "./js/pages/indices/page.js";
import { loadWatchlist } from "./js/core/watchlist.js";

document.addEventListener("DOMContentLoaded", async () => {
  await loadWatchlist();
  const page = document.body.dataset.page;
  if (page === "ranking") initRanking();
  if (page === "calendar") initCalendar();
  if (page === "financials") initFinancials();
  if (page === "research") initResearch();
  if (page === "research-history") initResearchHistory();
  if (page === "watchlist") initWatchlist();
  if (page === "indices") initIndices();
});
