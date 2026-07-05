import { fetchJson } from "./js/core/api.js";
import { $, escapeHtml, setStatus } from "./js/core/dom.js";
import { formatDateTime, pctPoint } from "./js/core/format.js";
import {
  financialsUrl,
  isAshareMarket,
  rankingEndpoint,
  rankingStreamEndpoint
} from "./js/core/market.js";
import { state } from "./js/core/state.js";
import { primaryStockUrl, stockLinksHtml } from "./js/core/stockLinks.js";
import { rankingCacheLabel, readLocalRankingCache, writeLocalRankingCache } from "./js/pages/ranking/cache.js";
import {
  announcementPreviewCell,
  announcementReactionCell,
  metricGrowthCell,
  metricQoqLine,
  nextEarningsCell,
  rowSignalChips
} from "./js/pages/ranking/cells.js";
import {
  closeRankingProgressStream,
  hideRankingProgress,
  progressStageLabel,
  resetRankingProgress,
  updateRankingProgress
} from "./js/pages/ranking/progress.js";
import { persistAnalysisOptions, rankingQuery, restoreAnalysisOptions } from "./js/pages/ranking/options.js";
import { initCalendar } from "./js/pages/calendar/page.js";
import { initFinancials } from "./js/pages/financials/page.js";
import { initResearch } from "./js/pages/research/page.js";

function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u3400-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCompanyFilters(value = "") {
  const filters = [];
  const push = (text) => {
    const normalized = normalizeSearchText(text);
    if (normalized && !filters.includes(normalized)) filters.push(normalized);
  };
  String(value || "")
    .split(/[,，;；\n\r]+/)
    .forEach((chunk) => {
      push(chunk);
      const tokens = chunk.trim().split(/\s+/).filter(Boolean);
      const looksLikeTickerList = tokens.length > 1 && tokens.every((token) => /^[A-Z0-9._-]{1,8}$/.test(token));
      if (looksLikeTickerList) tokens.forEach(push);
    });
  return filters;
}

function rowMatchesCompanyFilter(row, filters) {
  if (!filters.length) return true;
  const haystack = normalizeSearchText(
    [
      row.symbol,
      row.name,
      row.exchange,
      ...(row.manualQueries || []),
      ...(row.reasons || []),
      ...(row.signals || []).map((signal) => signal.label)
    ].join(" ")
  );
  return filters.some((filter) => haystack.includes(filter));
}

function filteredRankingRows(rows) {
  const filters = parseCompanyFilters($("#focus-companies")?.value || "");
  return {
    filters,
    rows: filters.length ? rows.filter((row) => rowMatchesCompanyFilter(row, filters)) : rows
  };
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

function compactList(items, limit = 30) {
  if (!items?.length) return "";
  const visible = items.slice(0, limit);
  const rows = visible
    .map((item) => {
      const symbol = item.symbol ? `<strong>${escapeHtml(item.symbol)}</strong>` : "";
      const name = item.name ? ` ${escapeHtml(item.name)}` : "";
      const date = item.date ? `<strong>${escapeHtml(item.date)}</strong>` : "";
      const reason = item.reason ? ` — ${escapeHtml(item.reason)}` : "";
      const query = item.query ? `指定：${escapeHtml(item.query)} ` : "";
      const detail = item.error ? `；错误：${escapeHtml(item.error)}` : "";
      const filing = item.filingDate ? `；披露：${escapeHtml(item.filingDate)}` : "";
      const frame = item.frame ? `；frame：${escapeHtml(item.frame)}` : "";
      const concept = item.concept ? `；concept：${escapeHtml(item.concept)}` : "";
      const sources = item.sources?.length ? `；来源：${escapeHtml(item.sources.join("+"))}` : "";
      const calendarDates = item.calendarDates?.length
        ? `；日历：${escapeHtml(item.calendarDates.slice(0, 4).join(", "))}`
        : "";
      return `<li>${query}${date}${symbol}${name}${filing}${reason}${sources}${calendarDates}${frame}${concept}${detail}</li>`;
    })
    .join("");
  const more =
    items.length > limit ? `<li class="muted">还有 ${items.length - limit} 条未展开。</li>` : "";
  return `<ul>${rows}${more}</ul>`;
}

function diagnosticsTotal(counts, keys) {
  return keys.reduce((sum, key) => sum + (counts?.[key] || 0), 0);
}

function renderDiagnostics(payload) {
  const panel = $("#diagnostics-panel");
  if (!panel) return;
  const diagnostics = payload.diagnostics;
  if (!diagnostics) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

  const counts = diagnostics.counts || {};
  const hardIssueKeys = [
    "calendarFetchFailures",
    "frameFetchFailures",
    "missingSymbols",
    "manualCompanyMissing",
    "notEnrichedDueLimit",
    "marketDataMissing",
    "enrichFailures",
    "filingMissing",
    "textDocsMissing",
    "textScanFailures"
  ];
  const hardIssues = diagnosticsTotal(counts, hardIssueKeys);
  const selected = payload.totals.selectedForAnalysis ?? payload.totals.enriched;
  if (payload.market === "cn") {
    const actualCount = payload.totals.actualFilings ?? counts.actualFilings ?? payload.totals.scanned;
    const forecastCount = payload.totals.performanceForecasts ?? counts.forecastRows ?? 0;
    const forecastUsed = payload.totals.forecastUsed ?? counts.forecastUsed ?? 0;
    $("#coverage-summary").textContent = `A股 ${payload.range?.label || payload.reportingFrame?.label || ""} 正式财报 ${actualCount} 条，业绩预告 ${forecastCount} 条，预告入池 ${forecastUsed} 条，亮眼候选 ${payload.totals.candidates} 家，指定分析 ${payload.totals.forced || 0} 家，本次展示 ${selected} 家，最终入榜 ${payload.totals.ranked} 家。`;
  } else {
    const staticCount = payload.totals.configured;
    const calendarCount = payload.totals.calendarSymbols ?? 0;
    const combinedCount = payload.totals.combinedUniverse ?? staticCount;
    $("#coverage-summary").textContent = `静态股票池 ${staticCount} 家，最近披露窗口日历 ${calendarCount} 家，合并后 ${combinedCount} 家；SEC 匹配 ${payload.totals.scanned} 家，亮眼候选 ${payload.totals.candidates} 家，指定分析 ${payload.totals.forced || 0} 家，按披露时间选取 ${selected} 家，实际解析财报 ${payload.totals.enriched} 家，最终入榜 ${payload.totals.ranked} 家。分析缓存：复用 ${counts.analysisCacheHits || 0}，新算 ${counts.analysisCacheMisses || 0}。`;
  }
  const badge = $("#diagnostics-badge");
  badge.textContent = hardIssues ? `${hardIssues} 个需检查项` : "无接口/解析失败";
  badge.classList.toggle("has-issues", hardIssues > 0);

  const categories = payload.market === "cn" ? [
    ["manualCompanyMissing", "指定公司未匹配", "failure"],
    ["marketDataMissing", "估值/市值数据缺失", "failure"],
    ["textDocsMissing", "财报 PDF 缺失", "failure"],
    ["textScanFailures", "财报 PDF 解析失败", "failure"],
    ["forecastCoveredByReport", "预告已被正式财报覆盖", "notice"],
    ["notEnrichedDueLimit", "候选超过展示上限", "failure"],
    ["noPositiveScore", "有数据但未触发亮眼条件", "neutral"]
  ] : [
    ["manualCompanyMissing", "指定公司未匹配", "failure"],
    ["calendarFetchFailures", "Nasdaq 日历接口失败", "failure"],
    ["frameFetchFailures", "SEC frames 接口失败", "failure"],
    ["frameConceptUnavailable", "SEC frames 指标无聚合数据", "notice"],
    ["missingSymbols", "股票池未匹配 CIK", "failure"],
    ["notEnrichedDueLimit", "候选超过补全上限", "failure"],
    ["enrichFailures", "候选补全失败", "failure"],
    ["filingMissing", "财报缺失", "failure"],
    ["textDocsMissing", "文本主文档缺失", "failure"],
    ["textScanFailures", "财报文本解析失败", "failure"],
    ["filteredByDisclosureWindow", "披露窗口外，未入榜", "notice"],
    ["noCurrentFrameFacts", "SEC frames 无当前期事实，无法判断", "notice"],
    ["noPositiveScore", "有数据但未触发亮眼条件", "neutral"]
  ];

  $("#diagnostics-lists").innerHTML = categories
    .filter(([key]) => diagnostics[key]?.length)
    .map(([key, title, tone]) => {
      const count = diagnostics[key].length;
      return `<details class="diagnostic-group ${tone}" ${tone === "failure" ? "open" : ""}>
        <summary>
          <span>${escapeHtml(title)}</span>
          <strong>${count}</strong>
        </summary>
        ${compactList(diagnostics[key])}
      </details>`;
    })
    .join("");
}

function growthSortValue(metric) {
  if (!metric) return null;
  if (metric.turnaround) return Number.POSITIVE_INFINITY;
  return Number.isFinite(metric.growthPct) ? metric.growthPct : null;
}

function sortableValue(row, key) {
  if (key === "symbol") return row.symbol || "";
  if (key === "score") return row.score;
  if (key === "filingDate") {
    const time = Date.parse(row.filing?.filingDate || "");
    return Number.isNaN(time) ? null : time;
  }
  if (key === "nextEarningsDate") {
    const time = Date.parse(row.nextEarnings?.date || "");
    return Number.isNaN(time) ? null : time;
  }
  if (key === "reaction") {
    return row.announcementReaction?.post20?.pct ?? row.announcementReaction?.postLatest?.pct ?? null;
  }
  if (key === "preview") {
    const preview = row.announcementPreview;
    if (!preview || preview.status !== "ok") return null;
    return Number(preview.confirmScore || 0) - Number(preview.riskScore || 0);
  }
  if (key === "revenue") return growthSortValue(row.metrics?.revenue);
  if (key === "netIncome") return growthSortValue(row.metrics?.netIncome);
  if (key === "margin") {
    return row.metrics?.operatingMarginDelta ?? row.metrics?.grossMarginDelta ?? null;
  }
  if (key === "signals") return (row.signals?.length || 0) + (row.customFindings?.length || 0);
  return null;
}

function compareSortableValues(a, b) {
  const aMissing = a == null || a === "";
  const bMissing = b == null || b === "";
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (typeof a === "string" || typeof b === "string") {
    return String(a).localeCompare(String(b), "en", { numeric: true });
  }
  return a - b;
}

function sortedRankingRows(rows) {
  const { key, direction } = state.rankingSort;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const primary = compareSortableValues(sortableValue(a.row, key), sortableValue(b.row, key));
      const directed = direction === "asc" ? primary : -primary;
      if (directed !== 0) return directed;
      if (a.row.score !== b.row.score) return b.row.score - a.row.score;
      return a.index - b.index;
    })
    .map((item) => item.row);
}

function updateSortIndicators() {
  document.querySelectorAll("[data-sort-indicator]").forEach((indicator) => {
    const key = indicator.dataset.sortIndicator;
    indicator.textContent =
      key === state.rankingSort.key ? (state.rankingSort.direction === "asc" ? "↑" : "↓") : "↕";
  });
  document.querySelectorAll("[data-sort-key]").forEach((button) => {
    const active = button.dataset.sortKey === state.rankingSort.key;
    button.classList.toggle("active", active);
    button.setAttribute(
      "aria-sort",
      active ? (state.rankingSort.direction === "asc" ? "ascending" : "descending") : "none"
    );
  });
}

function scrollRankingTableToTop() {
  const panel = document.querySelector(".table-panel");
  if (!panel) return;
  const topbarHeight = document.querySelector(".topbar")?.offsetHeight || 0;
  const targetTop = panel.getBoundingClientRect().top + window.scrollY - topbarHeight - 10;
  window.scrollTo({
    top: Math.max(0, targetTop),
    behavior: "auto"
  });
}

function setRankingSort(key) {
  const descendingByDefault = new Set([
    "score",
    "filingDate",
    "preview",
    "reaction",
    "revenue",
    "netIncome",
    "margin",
    "signals"
  ]);
  if (state.rankingSort.key === key) {
    state.rankingSort.direction = state.rankingSort.direction === "asc" ? "desc" : "asc";
  } else {
    state.rankingSort.key = key;
    state.rankingSort.direction = descendingByDefault.has(key) ? "desc" : "asc";
  }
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

function initRanking() {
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


document.addEventListener("DOMContentLoaded", () => {
  const page = document.body.dataset.page;
  if (page === "ranking") initRanking();
  if (page === "calendar") initCalendar();
  if (page === "financials") initFinancials();
  if (page === "research") initResearch();
});
