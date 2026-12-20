import { fetchJson } from "../../core/api.js";
import { $, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import {
  companyProfilesEndpoint,
  isAshareMarket,
  isHkMarket,
  rankingEndpoint,
  rankingStreamEndpoint
} from "../../core/market.js";
import { state } from "../../core/state.js";
import { addWatchlistItem, createWatchlistItemFromRankingRow } from "../../core/watchlist.js";
import { rankingCacheLabel, readLocalRankingCache, writeLocalRankingCache } from "./cache.js";
import {
  closeRankingProgressStream,
  hideRankingProgress,
  progressStageLabel,
  resetRankingProgress,
  updateRankingProgress
} from "./progress.js";
import { persistAnalysisOptions, rankingQuery, restoreAnalysisOptions } from "./options.js";
import { renderDiagnostics } from "./diagnostics.js";
import { filteredRankingRows, normalizeSearchText } from "./filters.js";
import { renderRankingTable } from "./table.js";
import {
  setRankingSortState,
  updateSortIndicators
} from "./sort.js";

const productHydrationRequests = new WeakSet();
const PROFILE_HYDRATION_BATCH_SIZE = 100;

function productTextFromProfile(profile, market) {
  if (!profile) return "";
  const value =
    profile.productSummary ||
    (market === "cn" ? profile.mainBusiness : "") ||
    profile.industry ||
    "";
  return String(value)
    .replace(/^(?:主营业务|主要产品(?:包括|为)?|产品(?:主要)?包括)[：:\s]*/u, "")
    .trim();
}

async function hydrateRankingProducts(payload) {
  if (!payload?.rows?.length || productHydrationRequests.has(payload)) return;
  productHydrationRequests.add(payload);
  const symbols = [...new Set(payload.rows.map((row) => row.symbol).filter(Boolean))];
  if (!symbols.length) return;

  const profiles = {};
  for (let index = 0; index < symbols.length; index += PROFILE_HYDRATION_BATCH_SIZE) {
    const batch = symbols.slice(index, index + PROFILE_HYDRATION_BATCH_SIZE);
    try {
      const query = new URLSearchParams({ symbols: batch.join(",") });
      const result = await fetchJson(`${companyProfilesEndpoint()}?${query.toString()}`);
      Object.assign(profiles, result.profiles || {});
    } catch {
      // Product labels are supplementary; continue hydrating the remaining batches.
    }
    if (state.ranking !== payload) return;
  }

  payload.rows.forEach((row) => {
    if (!profiles[row.symbol]) return;
    row.productSummary = productTextFromProfile(profiles[row.symbol], payload.market);
  });
  renderRanking(payload);
}

function clearFocusAutoSearch() {
  if (!state.focusAutoSearchTimer) return;
  clearTimeout(state.focusAutoSearchTimer);
  state.focusAutoSearchTimer = null;
}

function scheduleFocusAutoSearch() {
  clearFocusAutoSearch();
  const focusText = $("#focus-companies")?.value?.trim() || "";
  const normalizedFocus = normalizeSearchText(focusText);
  if (!normalizedFocus || normalizedFocus.length < 2) {
    state.focusAutoSearchValue = "";
    return;
  }
  const visibleRows = state.ranking ? filteredRankingRows(state.ranking.rows).rows : [];
  if (visibleRows.length) {
    state.focusAutoSearchValue = "";
    return;
  }
  if (state.focusAutoSearchValue === normalizedFocus) return;
  setStatus("#ranking-status", "当前列表未找到匹配公司，稍后自动生成指定公司结果...");
  state.focusAutoSearchTimer = setTimeout(() => {
    state.focusAutoSearchTimer = null;
    const latestFocus = $("#focus-companies")?.value?.trim() || "";
    if (normalizeSearchText(latestFocus) !== normalizedFocus) return;
    const latestVisibleRows = state.ranking ? filteredRankingRows(state.ranking.rows).rows : [];
    if (latestVisibleRows.length) return;
    state.focusAutoSearchValue = normalizedFocus;
    void loadRanking(false);
  }, 700);
}

function setRankingSort(key) {
  const previousKey = state.rankingSort.key;
  setRankingSortState(key);
  updateSortIndicators();
  if (isAshareMarket() && (key === "filingDate" || previousKey === "filingDate")) {
    void loadRanking(false);
    return;
  }
  if (state.ranking) renderRanking(state.ranking, { scrollToTop: true });
}

async function handleRankingWatchlistAdd(event) {
  const button = event.target.closest("[data-watchlist-symbol]");
  if (!button || !state.ranking) return;
  const symbol = button.dataset.watchlistSymbol || "";
  const row = state.ranking.rows.find((item) => String(item.symbol || "").toUpperCase() === symbol.toUpperCase());
  if (!row) {
    setStatus("#ranking-status", "添加自选失败：当前榜单里没有找到这家公司。", "error");
    return;
  }
  const rank = Number(button.dataset.watchlistRank);
  const item = createWatchlistItemFromRankingRow(row, state.ranking.market, Number.isFinite(rank) ? rank : null);
  let saved;
  try {
    saved = await addWatchlistItem(item);
  } catch (error) {
    setStatus("#ranking-status", `添加自选失败：${error.message}`, "error");
    return;
  }
  if (!saved) {
    setStatus("#ranking-status", "添加自选失败：公司代码为空。", "error");
    return;
  }
  button.textContent = "已自选";
  button.disabled = true;
  setStatus("#ranking-status", `${saved.symbol} 已加入我的自选。`, "ok");
}

function renderRanking(payload, options = {}) {
  state.ranking = payload;
  const display = filteredRankingRows(payload.rows);
  const rowsToDisplay = display.rows;
  const hasCompanyFilter = display.filters.length > 0;
  const reportLabel = payload.reportingFrame?.label
    ? `报告期 ${payload.reportingFrame.label}`
    : payload.range.label;
  $("#ranking-subtitle").textContent =
    payload.market === "cn"
      ? `${payload.range.label || reportLabel} | 披露窗口 ${payload.range.start} 至 ${payload.range.today} | 更新 ${formatDateTime(payload.generatedAt)}`
      : `${payload.range.label || reportLabel} | 披露窗口 ${payload.range.start} 至 ${payload.range.today} | 更新 ${formatDateTime(payload.generatedAt)}`;
  $("#summary-scanned").textContent = payload.totals.scanned;
  $("#summary-ranked").textContent = hasCompanyFilter
    ? `${rowsToDisplay.length}/${payload.totals.ranked}`
    : payload.totals.ranked;
  $("#summary-hot").textContent = rowsToDisplay.filter((row) => row.highlight).length;
  $("#summary-cache").textContent = rankingCacheLabel(payload.cache);
  renderDiagnostics(payload);
  renderRankingTable(payload, rowsToDisplay, options);
  void hydrateRankingProducts(payload);
}

function rankingTimingText(payload) {
  if (payload.cache === "hit") return "命中服务端缓存";
  if (payload.cache === "local") return "本地缓存";
  if (Number.isFinite(payload.elapsedMs)) return `用时 ${(payload.elapsedMs / 1000).toFixed(1)} 秒`;
  return "已更新";
}

function rankingCompletionMessage(payload, prefix = "完成") {
  const forcedText = payload.totals.forced ? `，指定分析 ${payload.totals.forced} 家` : "";
  return `${prefix}：${payload.totals.ranked} 家入榜${forcedText}，${rankingTimingText(payload)}。`;
}

async function loadRanking(force = false) {
  clearFocusAutoSearch();
  closeRankingProgressStream();
  const requestId = ++state.rankingRequestId;
  const button = $("#refresh-ranking");
  const applyButtons = [$("#apply-ranking"), $("#apply-ranking-inline")].filter(Boolean);
  const setLoading = (loading) => {
    button.disabled = loading;
    applyButtons.forEach((applyButton) => {
      applyButton.disabled = loading;
    });
    button.classList.toggle("loading", loading);
  };
  persistAnalysisOptions();
  const cacheQuery = rankingQuery(false);
  const requestQuery = rankingQuery(force);
  const cachedPayload = readLocalRankingCache(cacheQuery);

  if (cachedPayload) {
    renderRanking(cachedPayload);
    hideRankingProgress();
    setLoading(false);
    const savedAt = formatDateTime(cachedPayload.localSavedAt || cachedPayload.generatedAt);
    const cacheScope = cachedPayload.localCacheMatch === "exact" ? "当前设置本地缓存" : "上一次本地结果";
    setStatus(
      "#ranking-status",
      `显示${cacheScope}（${savedAt}），正在后台${force ? "强制" : ""}刷新...`
    );
    try {
      const payload = await fetchJson(`${rankingEndpoint()}${requestQuery ? `?${requestQuery}` : ""}`);
      if (requestId !== state.rankingRequestId) return;
      writeLocalRankingCache(payload, cacheQuery);
      renderRanking(payload);
      hideRankingProgress();
      setStatus("#ranking-status", rankingCompletionMessage(payload, "后台刷新完成"), "ok");
    } catch (error) {
      if (requestId !== state.rankingRequestId) return;
      hideRankingProgress();
      setStatus("#ranking-status", `后台刷新失败，继续显示本地缓存：${error.message}`, "error");
    }
    return;
  }

  setLoading(true);
  resetRankingProgress(force ? "准备强制刷新数据..." : "准备读取缓存或刷新数据...");
  setStatus(
    "#ranking-status",
    force
      ? isAshareMarket()
        ? "正在刷新东方财富 A股财报数据，首次可能需要几十秒..."
        : isHkMarket()
          ? "正在刷新港股主板行情、财务指标和港交所日历..."
        : "正在从 SEC 刷新，首次可能需要几十秒到一两分钟..."
      : "正在应用设置并读取缓存..."
  );

  if (window.EventSource) {
    const source = new EventSource(`${rankingStreamEndpoint()}${requestQuery ? `?${requestQuery}` : ""}`);
    state.rankingEventSource = source;
    let completed = false;

    source.addEventListener("progress", (event) => {
      if (requestId !== state.rankingRequestId) return;
      const progress = JSON.parse(event.data);
      updateRankingProgress(progress);
      setStatus("#ranking-status", `${progressStageLabel(progress.stage)}：${progress.message || ""}`);
    });

    source.addEventListener("result", (event) => {
      if (requestId !== state.rankingRequestId) {
        source.close();
        return;
      }
      completed = true;
      source.close();
      state.rankingEventSource = null;
      const payload = JSON.parse(event.data);
      writeLocalRankingCache(payload, cacheQuery);
      renderRanking(payload);
      updateRankingProgress({
        stage: "complete",
        message: rankingCompletionMessage(payload),
        elapsedMs: payload.elapsedMs || 0
      });
      setStatus("#ranking-status", rankingCompletionMessage(payload), "ok");
      setLoading(false);
    });

    source.addEventListener("ranking-error", (event) => {
      if (requestId !== state.rankingRequestId) {
        source.close();
        return;
      }
      completed = true;
      source.close();
      state.rankingEventSource = null;
      const payload = JSON.parse(event.data);
      updateRankingProgress({
        stage: "error",
        message: payload.error || "刷新失败",
        elapsedMs: payload.elapsedMs || 0
      });
      setStatus("#ranking-status", `刷新失败：${payload.error || "未知错误"}`, "error");
      setLoading(false);
    });

    source.onerror = () => {
      if (completed || requestId !== state.rankingRequestId) return;
      completed = true;
      source.close();
      state.rankingEventSource = null;
      updateRankingProgress({
        stage: "error",
        message: "进度连接中断，请重试",
        elapsedMs: 0
      });
      setStatus("#ranking-status", "刷新失败：进度连接中断，请重试。", "error");
      setLoading(false);
    };
    return;
  }

  try {
    updateRankingProgress({
      stage: "fallback",
      message: "当前浏览器不支持流式进度，改用普通请求",
      elapsedMs: 0
    });
    const payload = await fetchJson(`${rankingEndpoint()}${requestQuery ? `?${requestQuery}` : ""}`);
    if (requestId !== state.rankingRequestId) return;
    writeLocalRankingCache(payload, cacheQuery);
    renderRanking(payload);
    setStatus("#ranking-status", rankingCompletionMessage(payload), "ok");
  } catch (error) {
    if (requestId !== state.rankingRequestId) return;
    setStatus("#ranking-status", `刷新失败：${error.message}`, "error");
  } finally {
    if (requestId !== state.rankingRequestId) return;
    setLoading(false);
  }
}

export function initRanking() {
  $("#refresh-ranking").addEventListener("click", () => loadRanking(true));
  $("#apply-ranking")?.addEventListener("click", () => loadRanking(false));
  $("#apply-ranking-inline")?.addEventListener("click", () => loadRanking(false));
  $("#ranking-body")?.addEventListener("click", handleRankingWatchlistAdd);
  restoreAnalysisOptions();
  ["analysis-limit", "reuse-analysis", "include-cash-flow", "cash-flow-threshold", "focus-companies", "custom-keywords"].forEach((id) => {
    const element = document.getElementById(id);
    if (element) element.addEventListener("change", persistAnalysisOptions);
  });
  $("#focus-companies")?.addEventListener("input", () => {
    persistAnalysisOptions();
    if (state.ranking) renderRanking(state.ranking);
    scheduleFocusAutoSearch();
  });
  $("#focus-companies")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void loadRanking(false);
    }
  });
  document.querySelectorAll("[data-sort-key]").forEach((button) => {
    button.addEventListener("click", () => setRankingSort(button.dataset.sortKey));
  });
  if (isAshareMarket() || isHkMarket()) setRankingSortState("score");
  updateSortIndicators();
  loadRanking(false);
}
