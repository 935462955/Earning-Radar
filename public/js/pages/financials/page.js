import { fetchJson } from "../../core/api.js";
import { $, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import { state } from "../../core/state.js";
import { addWatchlistItem, createWatchlistItemFromFinancialPayload, isInWatchlist } from "../../core/watchlist.js";
import {
  renderFinancialAiPanel,
  renderFinancialMinesweeperPanel,
  renderFinancialValidationProgressPanel
} from "./aiPanel.js";
import { disposeFinancialCharts, renderFinancialCharts } from "./charts.js";
import {
  financialDisplayPoints,
  financialMetricMap,
  financialPageParams,
  financialValue,
  formatFinancialValue,
  pointLabel,
  yoyValue
} from "./helpers.js";
import { renderFinancialLeaderValidation } from "./leaderValidation.js";
import { ensureFinancialCompanyProfile, renderFinancialCompanyProfile } from "./profile.js";
import { renderFinancialCards, renderFinancialTable } from "./summary.js";

const WATCHLIST_METRICS = [
  "revenue",
  "netIncome",
  "operatingCashFlow",
  "freeCashFlow",
  "cash",
  "debtAssetRatio"
];

let analysisProgressPollToken = 0;
let validationProgressPollToken = 0;
let latestAnalysisProgress = null;
let latestValidationProgress = null;

function financialAnalysisRequestId(params = financialPageParams()) {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${params.market}-${params.symbol}-${random}`.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
}

function waitForProgressPoll(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stopFinancialAnalysisProgressPolling() {
  analysisProgressPollToken += 1;
}

async function pollFinancialAnalysisProgress(requestId) {
  const token = ++analysisProgressPollToken;
  while (token === analysisProgressPollToken) {
    try {
      const progress = await fetchJson(
        `/api/financials/analyze/progress?requestId=${encodeURIComponent(requestId)}`
      );
      if (token !== analysisProgressPollToken) return;
      if (progress.status && progress.status !== "missing") {
        latestAnalysisProgress = progress;
        renderFinancialAi({ status: "loading", analysisMode: "analysis", analysisProgress: progress });
        if (progress.status === "completed" || progress.status === "failed") return;
      }
    } catch {
      // The analysis request remains authoritative; a transient polling failure
      // should not turn the whole analysis into an error.
    }
    await waitForProgressPoll(800);
  }
}

function stopFinancialValidationProgressPolling() {
  validationProgressPollToken += 1;
}

async function pollFinancialValidationProgress(requestId) {
  const token = ++validationProgressPollToken;
  while (token === validationProgressPollToken) {
    try {
      const progress = await fetchJson(
        `/api/financials/analyze/progress?requestId=${encodeURIComponent(requestId)}`
      );
      if (token !== validationProgressPollToken) return;
      if (progress.status && progress.status !== "missing") {
        latestValidationProgress = progress;
        renderFinancialValidationProgressPanel({ status: "loading", analysisProgress: progress });
        if (progress.status === "completed" || progress.status === "failed") return;
      }
    } catch {
      // The validation request remains authoritative; polling is best-effort.
    }
    await waitForProgressPoll(800);
  }
}

function financialWatchlistSnapshot(payload) {
  const points = financialDisplayPoints(payload);
  const latestIndex = points.length - 1;
  const latest = points[latestIndex] || {};
  const metricMap = financialMetricMap(payload);
  const metrics = Object.fromEntries(
    WATCHLIST_METRICS.map((key) => {
      const metric = metricMap[key] || { label: key, unit: "money" };
      const value = financialValue(latest, key);
      return [
        key,
        {
          key,
          label: metric.label || key,
          unit: metric.unit || "money",
          value,
          display: formatFinancialValue(value, payload, metric.unit),
          yoy: yoyValue(points, latestIndex, key)
        }
      ];
    })
  );
  return {
    latestPeriod: pointLabel(latest),
    latestDate: latest.date || "",
    source: payload.source || "",
    generatedAt: payload.generatedAt || "",
    unitLabel: payload.unitLabel || "",
    currency: payload.currency || "",
    metrics
  };
}

function updateFinancialWatchlistButton(payload = state.financialPayload) {
  const button = $("#add-financial-watchlist");
  if (!button) return;
  if (!payload?.symbol) {
    button.disabled = true;
    button.textContent = "添加到自选";
    return;
  }
  const saved = isInWatchlist(payload.market, payload.symbol);
  button.disabled = saved;
  button.textContent = saved ? "已自选" : "添加到自选";
}

function updateFinancialMinesweeperButton(payload = state.financialPayload) {
  const button = $("#run-financial-minesweeper");
  if (!button) return;
  button.disabled = !payload?.symbol;
  if (!button.classList.contains("loading")) button.textContent = "财报排雷";
}

async function handleFinancialWatchlistAdd() {
  const payload = state.financialPayload;
  if (!payload?.symbol) {
    setStatus("#financial-status", "添加自选失败：缺少当前公司数据。", "error");
    return;
  }
  const item = createWatchlistItemFromFinancialPayload(payload, financialWatchlistSnapshot(payload));
  let saved;
  try {
    saved = await addWatchlistItem(item);
  } catch (error) {
    setStatus("#financial-status", `添加自选失败：${error.message}`, "error");
    return;
  }
  if (!saved) {
    setStatus("#financial-status", "添加自选失败：公司代码为空。", "error");
    return;
  }
  updateFinancialWatchlistButton(payload);
  setStatus("#financial-status", `${saved.symbol} 已加入我的自选。`, "ok");
}

function renderFinancialAi(payload) {
  renderFinancialAiPanel(payload, { onRerun: loadFinancialAiAnalysis });
}

function renderFinancialMinesweeper(payload) {
  renderFinancialMinesweeperPanel(payload);
}

function applyAiLeaderValidation(payload) {
  const validation = payload?.analysis?.leaderValidation;
  if (!validation || !state.financialPayload) return;
  const rounds = Array.isArray(payload.gapRounds) ? payload.gapRounds.length : 0;
  state.financialPayload = {
    ...state.financialPayload,
    leaderValidation: {
      ...validation,
      framework: "AI补证后七项验证",
      latestPeriod: payload.latestPeriod || state.financialPayload.leaderValidation?.latestPeriod || "",
      sourceLabel: `${payload.provider === "codex" ? "Codex" : payload.provider === "openai" ? "OpenAI" : "AI"} · ${payload.cache === "hit" ? "缓存" : "新分析"} · ${rounds} 轮补证`
    }
  };
  renderFinancialLeaderValidation(state.financialPayload);
}

function renderFinancials(payload) {
  const points = financialDisplayPoints(payload);
  const name = payload.name || financialPageParams().name || payload.symbol;
  state.financialPayload = payload;
  state.financialAiAnalysis = null;
  state.financialMinesweeper = null;
  const aiPanel = $("#financial-ai-panel");
  if (aiPanel) {
    aiPanel.hidden = true;
    aiPanel.innerHTML = "";
  }
  const minesweeperPanel = $("#financial-minesweeper-panel");
  if (minesweeperPanel) {
    minesweeperPanel.hidden = true;
    minesweeperPanel.innerHTML = "";
  }
  renderFinancialValidationProgressPanel({ status: "missing" });
  const aiButton = $("#analyze-financials");
  if (aiButton) aiButton.disabled = false;
  const validationButton = $("#validate-financial-leader");
  if (validationButton) validationButton.disabled = false;
  updateFinancialMinesweeperButton(payload);
  updateFinancialWatchlistButton(payload);
  $("#financial-title").textContent = `${payload.symbol} ${name}`;
  $("#financial-subtitle").textContent = `${payload.market === "cn" ? "A股" : "美股"} | ${payload.source} | 更新 ${formatDateTime(
    payload.generatedAt
  )}`;
  renderFinancialCompanyProfile(payload);
  void ensureFinancialCompanyProfile(payload);
  renderFinancialCards(payload);
  renderFinancialLeaderValidation(payload);
  if (!points.length) {
    disposeFinancialCharts();
    $("#financial-charts").innerHTML = '<div class="empty-cell">暂无历史财务数据。</div>';
    $("#financial-table").innerHTML = "";
    return;
  }
  renderFinancialCharts(payload, points);
  $("#financial-table").innerHTML = renderFinancialTable(payload, points);
}

async function loadFinancialMinesweeper(force = false) {
  const params = financialPageParams();
  const button = $("#run-financial-minesweeper");
  if (button) {
    button.disabled = true;
    button.classList.add("loading");
    button.textContent = "排雷中";
  }
  renderFinancialMinesweeper({ status: "loading" });
  try {
    const payload = await fetchJson(
      `/api/financials/minesweeper?market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}`
    );
    state.financialMinesweeper = payload;
    renderFinancialMinesweeper(payload);
  } catch (error) {
    renderFinancialMinesweeper({ status: "error", message: error.message });
  } finally {
    if (button) {
      button.disabled = !state.financialPayload;
      button.classList.remove("loading");
      button.textContent = "财报排雷";
    }
  }
}

async function loadFinancialAiAnalysis(force = false, options = {}) {
  const params = financialPageParams();
  const button = $("#analyze-financials");
  const requestId = options.cacheOnly ? "" : financialAnalysisRequestId(params);
  if (button && !options.cacheOnly) {
    button.disabled = true;
    button.classList.add("loading");
    button.textContent = force ? "重新分析中" : "大模型分析中";
  }
  if (!options.cacheOnly) {
    latestAnalysisProgress = null;
    renderFinancialAi({ status: "loading", analysisMode: "analysis", analysisProgress: null });
    void pollFinancialAnalysisProgress(requestId);
  }
  try {
    const cacheOnly = options.cacheOnly ? "&cacheOnly=1" : "";
    const progressRequest = requestId ? `&requestId=${encodeURIComponent(requestId)}` : "";
    const payload = await fetchJson(
      `/api/financials/analyze?mode=analysis&market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}${cacheOnly}${progressRequest}`
    );
    if (!options.cacheOnly) stopFinancialAnalysisProgressPolling();
    if (options.cacheOnly && payload.status === "missing") return;
    state.financialAiAnalysis = payload;
    renderFinancialAi(payload);
  } catch (error) {
    if (!options.cacheOnly) {
      stopFinancialAnalysisProgressPolling();
      const serverProgress = error.payload?.analysisProgress || null;
      if (serverProgress) latestAnalysisProgress = serverProgress;
      if (!latestAnalysisProgress && requestId) {
        try {
          const progress = await fetchJson(
            `/api/financials/analyze/progress?requestId=${encodeURIComponent(requestId)}`
          );
          if (progress.status && progress.status !== "missing") latestAnalysisProgress = progress;
        } catch {
          // Keep the original analysis error; progress polling is best-effort.
        }
      }
      renderFinancialAi({ status: "error", message: error.message, analysisProgress: latestAnalysisProgress });
    }
  } finally {
    if (button && !options.cacheOnly) {
      button.disabled = !state.financialPayload;
      button.classList.remove("loading");
      button.textContent = "大模型分析";
    }
  }
}

async function loadFinancialLeaderValidation(force = false, options = {}) {
  const params = financialPageParams();
  const button = $("#validate-financial-leader");
  const requestId = options.cacheOnly ? "" : financialAnalysisRequestId(params);
  if (button && !options.cacheOnly) {
    button.disabled = true;
    button.classList.add("loading");
    button.textContent = force ? "重新验证中" : "七项验证中";
  }
  if (!options.cacheOnly) {
    latestValidationProgress = null;
    renderFinancialValidationProgressPanel({ status: "loading", analysisProgress: null });
    void pollFinancialValidationProgress(requestId);
    setStatus("#financial-status", "正在执行 AI 七项验证并按证据缺口自动补证...");
  }
  try {
    const cacheOnly = options.cacheOnly ? "&cacheOnly=1" : "";
    const progressRequest = requestId ? `&requestId=${encodeURIComponent(requestId)}` : "";
    const payload = await fetchJson(
      `/api/financials/analyze?mode=validation&market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}${cacheOnly}${progressRequest}`
    );
    if (!options.cacheOnly) stopFinancialValidationProgressPolling();
    if (options.cacheOnly && payload.status === "missing") return;
    if (payload.status === "ok") {
      applyAiLeaderValidation(payload);
      if (!options.cacheOnly) {
        renderFinancialValidationProgressPanel({ status: "ok", analysisProgress: payload.analysisProgress });
        setStatus("#financial-status", "AI 七项验证完成。", "ok");
      }
    } else if (!options.cacheOnly) {
      renderFinancialValidationProgressPanel({
        status: "error",
        message: payload.message || "AI 七项验证未完成。",
        analysisProgress: payload.analysisProgress || latestValidationProgress
      });
      setStatus("#financial-status", payload.message || "AI 七项验证未完成。", "error");
    }
  } catch (error) {
    if (!options.cacheOnly) {
      stopFinancialValidationProgressPolling();
      const serverProgress = error.payload?.analysisProgress || latestValidationProgress;
      renderFinancialValidationProgressPanel({
        status: "error",
        message: error.message,
        analysisProgress: serverProgress
      });
      setStatus("#financial-status", `AI 七项验证失败：${error.message}`, "error");
    }
  } finally {
    if (button && !options.cacheOnly) {
      button.disabled = !state.financialPayload;
      button.classList.remove("loading");
      button.textContent = "AI 七项验证";
    }
  }
}

async function loadFinancials(force = false) {
  const params = financialPageParams();
  const button = $("#refresh-financials");
  if (button) {
    button.disabled = true;
    button.classList.add("loading");
  }
  setStatus("#financial-status", force ? "正在刷新财务报表数据..." : "正在读取财务报表数据...");
  try {
    const payload = await fetchJson(
      `/api/financials?market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}`
    );
    renderFinancials(payload);
    loadFinancialAiAnalysis(false, { cacheOnly: true });
    loadFinancialLeaderValidation(false, { cacheOnly: true });
    setStatus("#financial-status", `完成：读取 ${financialDisplayPoints(payload).length} 个报告期。`, "ok");
  } catch (error) {
    setStatus("#financial-status", `读取失败：${error.message}`, "error");
    updateFinancialWatchlistButton(null);
    updateFinancialMinesweeperButton(null);
    loadFinancialAiAnalysis(false, { cacheOnly: true });
    loadFinancialLeaderValidation(false, { cacheOnly: true });
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove("loading");
    }
  }
}

export function initFinancials() {
  const params = financialPageParams();
  document.body.dataset.market = params.market;
  if (!params.symbol) {
    setStatus("#financial-status", "缺少公司代码。", "error");
    return;
  }
  $("#refresh-financials")?.addEventListener("click", () => loadFinancials(true));
  $("#analyze-financials")?.addEventListener("click", () => loadFinancialAiAnalysis(false));
  $("#validate-financial-leader")?.addEventListener("click", () => loadFinancialLeaderValidation(false));
  $("#run-financial-minesweeper")?.addEventListener("click", () => loadFinancialMinesweeper(false));
  $("#add-financial-watchlist")?.addEventListener("click", handleFinancialWatchlistAdd);
  window.addEventListener("resize", () => {
    state.financialCharts.forEach((chart) => chart.resize());
  });
  loadFinancials(false);
}
