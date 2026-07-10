import { fetchJson } from "../../core/api.js";
import { $, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import { state } from "../../core/state.js";
import { addWatchlistItem, createWatchlistItemFromFinancialPayload, isInWatchlist } from "../../core/watchlist.js";
import { renderFinancialAiPanel } from "./aiPanel.js";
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

function handleFinancialWatchlistAdd() {
  const payload = state.financialPayload;
  if (!payload?.symbol) {
    setStatus("#financial-status", "添加自选失败：缺少当前公司数据。", "error");
    return;
  }
  const item = createWatchlistItemFromFinancialPayload(payload, financialWatchlistSnapshot(payload));
  const saved = addWatchlistItem(item);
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
  const aiPanel = $("#financial-ai-panel");
  if (aiPanel) {
    aiPanel.hidden = true;
    aiPanel.innerHTML = "";
  }
  const aiButton = $("#analyze-financials");
  if (aiButton) aiButton.disabled = false;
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

async function loadFinancialAiAnalysis(force = false, options = {}) {
  const params = financialPageParams();
  const button = $("#analyze-financials");
  if (button && !options.cacheOnly) {
    button.disabled = true;
    button.classList.add("loading");
    button.textContent = force ? "重新分析中" : "AI 分析中";
  }
  if (!options.cacheOnly) renderFinancialAi({ status: "loading" });
  try {
    const cacheOnly = options.cacheOnly ? "&cacheOnly=1" : "";
    const payload = await fetchJson(
      `/api/financials/analyze?market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}${cacheOnly}`
    );
    if (options.cacheOnly && payload.status === "missing") return;
    state.financialAiAnalysis = payload;
    if (payload.status === "ok") applyAiLeaderValidation(payload);
    renderFinancialAi(payload);
  } catch (error) {
    if (!options.cacheOnly) renderFinancialAi({ status: "error", message: error.message });
  } finally {
    if (button && !options.cacheOnly) {
      button.disabled = !state.financialPayload;
      button.classList.remove("loading");
      button.textContent = "AI 分析";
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
    setStatus("#financial-status", `完成：读取 ${financialDisplayPoints(payload).length} 个报告期。`, "ok");
  } catch (error) {
    setStatus("#financial-status", `读取失败：${error.message}`, "error");
    updateFinancialWatchlistButton(null);
    loadFinancialAiAnalysis(false, { cacheOnly: true });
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
  $("#add-financial-watchlist")?.addEventListener("click", handleFinancialWatchlistAdd);
  window.addEventListener("resize", () => {
    state.financialCharts.forEach((chart) => chart.resize());
  });
  loadFinancials(false);
}
