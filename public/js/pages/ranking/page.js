import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime, pctPoint } from "../../core/format.js";
import {
  financialsUrl,
  isAshareMarket,
  rankingEndpoint,
  rankingStreamEndpoint
} from "../../core/market.js";
import { state } from "../../core/state.js";
import { primaryStockUrl, stockLinksHtml } from "../../core/stockLinks.js";
import { rankingCacheLabel, readLocalRankingCache, writeLocalRankingCache } from "./cache.js";
import {
  announcementPreviewCell,
  announcementReactionCell,
  metricGrowthCell,
  metricQoqLine,
  nextEarningsCell,
  rowSignalChips
} from "./cells.js";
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
import {
  scrollRankingTableToTop,
  setRankingSortState,
  sortedRankingRows,
  updateSortIndicators
} from "./sort.js";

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
  setRankingSortState(key);
  updateSortIndicators();
  if (state.ranking) renderRanking(state.ranking, { scrollToTop: true });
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

  const body = $("#ranking-body");
  if (!payload.rows.length) {
    body.innerHTML = '<tr><td colspan="12" class="empty-cell">当前股票池暂无符合条件的财报。</td></tr>';
    return;
  }
  if (!rowsToDisplay.length) {
    body.innerHTML =
      '<tr><td colspan="12" class="empty-cell">未找到匹配指定公司的结果；清空“指定公司”后可查看全部。</td></tr>';
    return;
  }

  updateSortIndicators();
  body.innerHTML = sortedRankingRows(rowsToDisplay)
    .map((row, index) => {
      const revenue = metricGrowthCell(row.metrics.revenue);
      const netIncome = metricGrowthCell(row.metrics.netIncome);
      const margin = [
        row.metrics.grossMarginDelta != null ? `毛 ${pctPoint(row.metrics.grossMarginDelta)}` : "",
        row.metrics.operatingMarginDelta != null ? `营 ${pctPoint(row.metrics.operatingMarginDelta)}` : ""
      ]
        .filter(Boolean)
        .join(" / ");
      const reasons = row.reasons?.length
        ? `<div class="reasons">${row.reasons.map(escapeHtml).join(" · ")}</div>`
        : "";
      const disclosureTiming = row.filing?.disclosureTiming || {};
      const disclosureTimingText =
        disclosureTiming.label && disclosureTiming.label !== "未知"
          ? `<div class="muted">公告 ${escapeHtml(disclosureTiming.time || "")} ${escapeHtml(disclosureTiming.label)}</div>`
          : "";
      return `<tr class="${row.highlight ? "is-hot" : ""}">
        <td class="rank-cell">${index + 1}</td>
        <td>
          <div class="company-cell">
            <a href="${escapeHtml(primaryStockUrl(row, payload.market))}" target="_blank" rel="noreferrer">${escapeHtml(
        row.symbol
      )}</a>
            ${row.forced ? '<span class="manual-badge">指定</span>' : ""}
            ${row.highlight ? '<span class="hot-badge">高景气</span>' : ""}
          </div>
          <div class="muted">${escapeHtml(row.name)}</div>
        </td>
        <td>
          <div class="score-bar" style="--score:${row.score}">
            <strong>${row.score}</strong>
          </div>
          ${reasons}
        </td>
        <td>
          <div>${escapeHtml(row.filing.form)} · ${escapeHtml(row.filing.reportDate || "--")}</div>
          <div class="muted">提交 ${escapeHtml(row.filing.filingDate)}</div>
          ${disclosureTimingText}
        </td>
        <td>${nextEarningsCell(row.nextEarnings)}</td>
        <td>${announcementPreviewCell(row.announcementPreview)}</td>
        <td>${announcementReactionCell(row.announcementReaction)}</td>
        <td>${revenue}<div class="muted">${escapeHtml(row.metrics.revenue?.current?.display || "")}</div></td>
        <td>${netIncome}<div class="muted">${escapeHtml(row.metrics.netIncome?.current?.display || "")}</div>${metricQoqLine(row.metrics.netIncome)}</td>
        <td>${margin || '<span class="muted">--</span>'}</td>
        <td><div class="signal-list">${rowSignalChips(row)}</div></td>
        <td class="link-cell">
          ${stockLinksHtml(row)}
          <a href="${escapeHtml(row.filing.url)}" target="_blank" rel="noreferrer">${row.sourceType === "forecast" ? "预告" : "财报"}</a>
          <a href="${escapeHtml(financialsUrl(row.symbol, payload.market, row.name))}" target="_blank" rel="noreferrer">财务分析</a>
        </td>
      </tr>`;
    })
    .join("");

  if (options.scrollToTop) {
    requestAnimationFrame(scrollRankingTableToTop);
  }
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
  updateSortIndicators();
  loadRanking(false);
}


