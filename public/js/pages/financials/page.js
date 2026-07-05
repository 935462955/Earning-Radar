import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime, pct } from "../../core/format.js";
import { renderAiSection as renderFinancialAiSection, renderListHtml } from "../../core/render.js";
import { state } from "../../core/state.js";
import {
  baseFinancialChartOption,
  chartContainer,
  countAxisFormatter,
  financialDisplayPoints,
  financialMetricMap,
  financialPageParams,
  financialSeries,
  financialValue,
  formatFinancialValue,
  marketCapChartPoints,
  moneyAxisFormatter,
  percentAxisFormatter,
  pointLabel,
  shareholderDisplayPoints,
  yoyValue
} from "./helpers.js";

function renderFinancialCards(payload) {
  const points = financialDisplayPoints(payload);
  const latest = points[points.length - 1] || {};
  const metricMap = financialMetricMap(payload);
  const cards = ["revenue", "netIncome", "operatingCashFlow", "freeCashFlow", "cash", "debtAssetRatio"].map((key) => {
    const metric = metricMap[key] || { label: key, unit: "money" };
    const value = financialValue(latest, key);
    const growth = yoyValue(points, points.length - 1, key);
    const growthClass = growth == null ? "muted" : growth >= 0 ? "good" : "bad";
    return `<div class="summary-item financial-summary-item">
      <span>${escapeHtml(metric.label)}</span>
      <strong>${formatFinancialValue(value, payload, metric.unit)}</strong>
      <small class="${growthClass}">同比 ${growth == null ? "--" : pct(growth)}</small>
    </div>`;
  });
  $("#financial-summary").innerHTML = cards.join("");
}

function disposeFinancialCharts() {
  state.financialCharts.forEach((chart) => chart.dispose());
  state.financialCharts = [];
}

function renderFinancialCharts(payload, points) {
  disposeFinancialCharts();
  const marketPoints = marketCapChartPoints(payload, points);
  const shareholderPoints = shareholderDisplayPoints(payload);
  const quarterCaption = payload.market === "us" ? "公司财年季度" : "季度";
  const quarterEndCaption = payload.market === "us" ? "公司财年季度末" : "季度末";
  const chartDefs = [
    {
      id: "financial-chart-market-cap",
      title: `市值与营收/净利润（${quarterCaption} + 最新市值）`,
      wide: true,
      points: marketPoints,
      yAxes: [
        { type: "value", name: `财报/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `市值/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, marketPoints, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, marketPoints, "netIncome", { type: "bar", color: "#10b981" }),
        financialSeries(payload, marketPoints, "marketCap", { type: "line", yAxisIndex: 1, color: "#111827" })
      ]
    },
    ...(shareholderPoints.length
      ? [
          {
            id: "financial-chart-shareholders",
            title: "股东人数趋势",
            points: shareholderPoints,
            yAxes: [
              {
                type: "value",
                name: "户数",
                axisLabel: { formatter: countAxisFormatter },
                splitLine: { lineStyle: { color: "#edf1f7" } }
              }
            ],
            series: [
              financialSeries(payload, shareholderPoints, "shareholderCount", {
                type: "line",
                color: "#dc2626"
              })
            ]
          }
        ]
      : []),
    {
      id: "financial-chart-income",
      title: `营收与利润（${quarterCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `利润/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, points, "netIncome", { type: "line", yAxisIndex: 1, color: "#0f9f6e" }),
        financialSeries(payload, points, "operatingProfit", { type: "line", yAxisIndex: 1, color: "#c98500" })
      ]
    },
    {
      id: "financial-chart-cash",
      title: `现金流、自由现金流与现金余额（${quarterCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `现金余额/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "operatingCashFlow", { type: "bar", color: "#0891b2" }),
        financialSeries(payload, points, "freeCashFlow", { type: "bar", color: "#22c55e" }),
        financialSeries(payload, points, "cash", { type: "line", yAxisIndex: 1, color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-quality",
      title: `资产质量（${quarterEndCaption}）`,
      yAxes: [{ type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } }],
      series: [
        financialSeries(payload, points, "accountsReceivable", { type: "bar", color: "#ef4444" }),
        financialSeries(payload, points, "inventory", { type: "bar", color: "#f59e0b" }),
        financialSeries(payload, points, "contractLiabilities", { type: "line", color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-debt",
      title: `总负债与资产负债率（${quarterEndCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: "比例", axisLabel: { formatter: percentAxisFormatter }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "totalLiabilities", { type: "bar", color: "#64748b" }),
        financialSeries(payload, points, "debtAssetRatio", { type: "line", yAxisIndex: 1, color: "#111827" })
      ]
    }
  ];
  $("#financial-charts").innerHTML = chartDefs
    .map((chart) => chartContainer(chart.title, chart.id, chart.wide))
    .join("");
  if (!window.echarts) {
    $("#financial-charts").innerHTML = '<div class="empty-cell">ECharts 加载失败，无法绘制图表。</div>';
    return;
  }
  chartDefs.forEach((definition) => {
    const element = document.getElementById(definition.id);
    if (!element) return;
    const chart = window.echarts.init(element, null, { renderer: "canvas" });
    chart.setOption(
      baseFinancialChartOption(
        definition.title,
        payload,
        definition.points || points,
        definition.yAxes,
        definition.series
      )
    );
    state.financialCharts.push(chart);
  });
}

function renderFinancialTable(payload, points) {
  const metricMap = financialMetricMap(payload);
  const columns = [
    "marketCap",
    "revenue",
    "netIncome",
    "operatingCashFlow",
    "capex",
    "freeCashFlow",
    "cash",
    "contractLiabilities",
    "accountsReceivable",
    "inventory",
    "totalAssets",
    "totalLiabilities",
    "debtAssetRatio"
  ];
  return `<section class="table-panel financial-table-panel">
    <div class="table-scroll">
      <table class="ranking-table">
        <thead>
          <tr><th>报告期</th>${columns.map((key) => `<th>${escapeHtml(metricMap[key]?.label || key)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${[...points]
            .reverse()
            .map(
              (point) =>
                `<tr><td>${escapeHtml(pointLabel(point))}<div class="muted">${escapeHtml(point.date || "")}</div></td>${columns
                  .map((key) => `<td>${formatFinancialValue(financialValue(point, key), payload, metricMap[key]?.unit)}</td>`)
                  .join("")}</tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  </section>`;
}

function renderFinancialMethod(payload) {
  const notes = payload.accuracyNotes || [];
  $("#financial-method").innerHTML = `<div class="criteria-grid">
    <div>
      <span>横坐标口径</span>
      <strong>季度报告期</strong>
      <p>${payload.quarterly?.length ? "优先展示季度序列，最近 20 个报告期可通过底部滑块缩放。" : "当前公司缺少季度序列，回退到年度序列。"}</p>
    </div>
    <div>
      <span>数据来源</span>
      <strong>${escapeHtml(payload.market === "cn" ? "东方财富结构化报表" : "SEC companyfacts")}</strong>
      <p>${escapeHtml(payload.source || "")}</p>
    </div>
    <div>
      <span>准确性说明</span>
      <strong>不做缺失值猜算</strong>
      <p>${escapeHtml(notes.join(" ") || "缺失或无法明确归属季度的数据不会被强行估算。")}</p>
    </div>
  </div>`;
}

function evidenceStatusLabel(status) {
  return {
    ok: "已获取",
    partial: "部分",
    missing: "缺失",
    failed: "失败"
  }[status] || status || "--";
}

function evidenceStatusClass(status) {
  if (status === "ok") return "good";
  if (status === "failed") return "bad";
  return "muted";
}

function renderEvidenceCoverage(evidencePackage) {
  const coverage = evidencePackage?.coverage || [];
  if (!coverage.length) return "";
  return `<div class="ai-evidence-card">
    <div class="ai-evidence-title">
      <h3>资料覆盖</h3>
      <span>${escapeHtml(evidencePackage.source || "自动资料包")}</span>
    </div>
    <div class="ai-evidence-grid">
      ${coverage
        .map(
          (item) => `<div class="ai-evidence-item">
            <strong>${escapeHtml(item.title || item.category || "")}</strong>
            <span class="${evidenceStatusClass(item.status)}">${escapeHtml(evidenceStatusLabel(item.status))}</span>
            ${item.url ? `<a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">来源</a>` : ""}
            ${item.excerptCount ? `<small>${escapeHtml(`摘录 ${item.excerptCount} 条`)}</small>` : ""}
            ${item.riskExcerptCount ? `<small>${escapeHtml(`风险摘录 ${item.riskExcerptCount} 条`)}</small>` : ""}
            ${item.reason ? `<p>${escapeHtml(item.reason)}</p>` : ""}
          </div>`
        )
        .join("")}
    </div>
  </div>`;
}

function renderFinancialAiPanel(payload) {
  const panel = $("#financial-ai-panel");
  if (!panel) return;
  if (payload.status === "missing") {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  if (payload.status === "loading") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型分析</span>
          <h2>正在分析财务报表...</h2>
        </div>
      </div>
      <p class="muted">仅在本次点击后调用模型，分析输入为当前页面已展示的结构化财务数据、公司主营资料和本地宏观行业上下文。</p>
    </section>`;
    return;
  }
  if (payload.status === "disabled") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型分析</span>
          <h2>未启用</h2>
        </div>
      </div>
      <p>${escapeHtml(payload.message || "未配置大模型 API Key。")}</p>
      <code class="setup-line">${escapeHtml(payload.setup || "OPENAI_API_KEY=\"你的 key\" npm start")}</code>
    </section>`;
    return;
  }
  if (payload.status === "error") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型分析</span>
          <h2>分析失败</h2>
        </div>
        <button class="secondary-button" id="rerun-financial-ai" type="button">重试</button>
      </div>
      <p class="bad">${escapeHtml(payload.message || "调用失败")}</p>
    </section>`;
    $("#rerun-financial-ai")?.addEventListener("click", () => loadFinancialAiAnalysis(true));
    return;
  }
  const analysis = payload.analysis || {};
  const providerLabel = payload.provider === "codex" ? "Codex" : payload.provider === "openai" ? "OpenAI" : "AI";
  const cacheLabel =
    payload.cache === "offline"
      ? "离线缓存"
      : payload.cache === "hit"
        ? "缓存"
        : "新分析";
  panel.innerHTML = `<section class="ai-analysis-card">
    <div class="ai-analysis-header">
      <div>
        <span>大模型分析</span>
        <h2>${escapeHtml(payload.symbol || "")} ${escapeHtml(payload.name || "")}</h2>
      </div>
      <div class="ai-analysis-actions">
        <small>${providerLabel} · ${escapeHtml(payload.model || "")} · ${cacheLabel} · ${escapeHtml(formatDateTime(payload.generatedAt))}</small>
        <button class="secondary-button" id="rerun-financial-ai" type="button">重新分析</button>
      </div>
    </div>
    <p class="ai-summary">${escapeHtml(analysis.summary || "")}</p>
    <div class="ai-overall">${escapeHtml(analysis.overall || "")}</div>
    ${renderEvidenceCoverage(payload.evidencePackage)}
    <div class="ai-analysis-grid">
      ${renderFinancialAiSection("增长", analysis.growth)}
      ${renderFinancialAiSection("盈利能力", analysis.profitability)}
      ${renderFinancialAiSection("现金流", analysis.cashFlow)}
      ${renderFinancialAiSection("资产负债", analysis.balanceSheet)}
      ${renderFinancialAiSection("产品壁垒/垄断性", analysis.productMoat)}
      ${renderFinancialAiSection("定价权", analysis.pricingPower)}
      ${renderFinancialAiSection("持续性", analysis.durability)}
      ${renderFinancialAiSection("经济/货币政策", analysis.macroPolicy)}
      ${renderFinancialAiSection("行业景气天花板", analysis.industryCeiling)}
      ${renderFinancialAiSection("增速确定性", analysis.growthCertainty)}
      ${renderFinancialAiSection("风险与异常", analysis.risks)}
      ${renderFinancialAiSection("后续关注", analysis.watchItems)}
    </div>
    <div class="ai-analysis-section ai-data-quality">
      <h3>数据准确性口径</h3>
      ${renderListHtml([...(payload.accuracyNotes || []), ...(analysis.dataQuality || [])])}
    </div>
    <p class="ai-disclaimer">${escapeHtml(analysis.disclaimer || "本分析仅基于公开结构化财务数据，不构成投资建议。")}</p>
  </section>`;
  $("#rerun-financial-ai")?.addEventListener("click", () => loadFinancialAiAnalysis(true));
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
  $("#financial-title").textContent = `${payload.symbol} ${name}`;
  $("#financial-subtitle").textContent = `${payload.market === "cn" ? "A股" : "美股"} | ${payload.source} | 更新 ${formatDateTime(
    payload.generatedAt
  )}`;
  renderFinancialCards(payload);
  renderFinancialMethod(payload);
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
  if (!options.cacheOnly) renderFinancialAiPanel({ status: "loading" });
  try {
    const cacheOnly = options.cacheOnly ? "&cacheOnly=1" : "";
    const payload = await fetchJson(
      `/api/financials/analyze?market=${encodeURIComponent(params.market)}&symbol=${encodeURIComponent(params.symbol)}${force ? "&force=1" : ""}${cacheOnly}`
    );
    if (options.cacheOnly && payload.status === "missing") return;
    state.financialAiAnalysis = payload;
    renderFinancialAiPanel(payload);
  } catch (error) {
    if (!options.cacheOnly) renderFinancialAiPanel({ status: "error", message: error.message });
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
  window.addEventListener("resize", () => {
    state.financialCharts.forEach((chart) => chart.resize());
  });
  loadFinancials(false);
}
