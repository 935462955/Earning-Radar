import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";

let payload = null;
let activeRegion = "all";
let selectedKey = "csi500";
let activeFrequency = "quarterly";
let historyChart = null;
const historyCache = new Map();

function finite(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function ratioText(value) {
  const number = finite(value);
  return number == null ? "--" : `${number.toFixed(number >= 100 ? 0 : 1)}×`;
}

function percentText(value) {
  const number = finite(value);
  return number == null ? "--" : `${(number * 100).toFixed(1)}%`;
}

function moneyText(value, currency, compact = false) {
  const number = finite(value);
  if (number == null) return "--";
  if (currency === "CNY") {
    if (Math.abs(number) >= 1e12) return `${(number / 1e12).toFixed(compact ? 1 : 2)} 万亿元`;
    if (Math.abs(number) >= 1e8) return `${(number / 1e8).toFixed(compact ? 0 : 1)} 亿元`;
    return `¥${number.toLocaleString("zh-CN", { maximumFractionDigits: 0 })}`;
  }
  if (Math.abs(number) >= 1e12) return `$${(number / 1e12).toFixed(compact ? 1 : 2)}T`;
  if (Math.abs(number) >= 1e9) return `$${(number / 1e9).toFixed(compact ? 0 : 1)}B`;
  return `$${number.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function dateText(value) {
  if (!value) return "--";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return formatDateTime(value);
}

function successfulIndices() {
  return (payload?.indices || []).filter((index) => index.status === "ok");
}

function visibleIndices() {
  const indices = payload?.indices || [];
  return activeRegion === "all" ? indices : indices.filter((index) => index.region === activeRegion);
}

function selectedIndex() {
  return (payload?.indices || []).find((index) => index.key === selectedKey && index.status === "ok")
    || successfulIndices()[0]
    || null;
}

function marketLabel(region) {
  return region === "cn" ? "A股" : "美股";
}

function renderSelected() {
  const index = selectedIndex();
  if (!index) return;
  selectedKey = index.key;
  $("#selected-index-region").textContent = marketLabel(index.region);
  $("#selected-index-title").textContent = `${index.name} · ${index.code}`;
  const snapshotSource = index.sourceUrl
    ? `${escapeHtml(index.source)} · <a href="${escapeHtml(index.sourceUrl)}" target="_blank" rel="noreferrer">核对财务来源</a>`
    : escapeHtml(index.source || "--");
  const peSource = index.peSourceUrl
    ? ` · PE：<a href="${escapeHtml(index.peSourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(index.peSource)}</a>`
    : "";
  $("#selected-index-source").innerHTML = `${snapshotSource}${peSource}`;
  $("#selected-index-pe-label").textContent = index.peLabel || "聚合 PE";
  $("#selected-index-pe").textContent = ratioText(index.aggregatePe);
  $("#selected-index-market-cap").textContent = moneyText(index.marketCap, index.currency);
  $("#selected-index-market-cap-note").textContent = `${dateText(index.dataAsOf)} · 公司总市值口径`;
  $("#selected-index-revenue").textContent = moneyText(index.revenue, index.currency);
  $("#selected-index-revenue-coverage").textContent = `市值覆盖 ${percentText(index.revenueCoverage)}`;
  $("#selected-index-net-income").textContent = moneyText(index.netIncome, index.currency);
  $("#selected-index-profit-coverage").textContent = `市值覆盖 ${percentText(index.profitCoverage)}`;
  $("#selected-index-ps").textContent = ratioText(index.aggregatePs);
  $("#selected-index-companies").textContent = `${index.companyCount}/${index.componentCount} 家有市值数据`;
  $("#index-top-title").textContent = `${index.name} 头部成分股`;
  renderTopRows(index);
}

function renderTopRows(index) {
  const rows = index.topConstituents || [];
  $("#index-top-body").innerHTML = rows.length ? rows.map((row) => `
    <tr>
      <td><strong>${escapeHtml(row.name)}</strong><small>${escapeHtml(row.symbol)}</small></td>
      <td>${moneyText(row.marketCap, index.currency, true)}</td>
      <td>${percentText(row.marketCapShare)}</td>
      <td>${moneyText(row.revenue, index.currency, true)}</td>
      <td class="${Number(row.netIncome) < 0 ? "negative-value" : ""}">${moneyText(row.netIncome, index.currency, true)}</td>
    </tr>`).join("") : '<tr><td colspan="5" class="empty-cell">暂无成分股明细。</td></tr>';
}

function renderComparisonTable() {
  const rows = visibleIndices();
  $("#index-comparison-body").innerHTML = rows.map((index) => {
    if (index.status !== "ok") {
      return `<tr class="index-row-unavailable"><td><strong>${escapeHtml(index.name)}</strong><small>${escapeHtml(index.code)}</small></td><td>${marketLabel(index.region)}</td><td colspan="7">${escapeHtml(index.error || "数据暂不可用")}</td></tr>`;
    }
    return `<tr class="index-select-row ${index.key === selectedKey ? "selected" : ""}" data-index-key="${escapeHtml(index.key)}" tabindex="0">
      <td><strong>${escapeHtml(index.name)}</strong><small>${escapeHtml(index.code)}</small></td>
      <td><span class="index-market-badge ${index.region}">${marketLabel(index.region)}</span></td>
      <td>${moneyText(index.marketCap, index.currency, true)}</td>
      <td>${moneyText(index.revenue, index.currency, true)}</td>
      <td class="${Number(index.netIncome) < 0 ? "negative-value" : ""}">${moneyText(index.netIncome, index.currency, true)}</td>
      <td><strong>${ratioText(index.aggregatePe)}</strong><small>${escapeHtml(index.peLabel || "聚合 PE")}</small></td>
      <td>${ratioText(index.aggregatePs)}</td>
      <td>${index.companyCount}/${index.componentCount}<small>营收 ${percentText(index.revenueCoverage)}</small></td>
      <td>${dateText(index.dataAsOf)}</td>
    </tr>`;
  }).join("");
  document.querySelectorAll(".index-select-row").forEach((row) => {
    const select = () => {
      selectedKey = row.dataset.indexKey;
      renderSelected();
      renderComparisonTable();
      loadSelectedHistory(false);
    };
    row.addEventListener("click", select);
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") select();
    });
  });
}

function historyRows(historyPayload) {
  const rows = historyPayload?.history || [];
  if (activeFrequency === "quarterly") return rows;
  const byYear = new Map();
  rows.forEach((row) => byYear.set(String(row.period || row.date).slice(0, 4), row));
  return [...byYear.entries()].map(([year, row]) => ({ ...row, displayPeriod: year }));
}

function historyTooltip(params, rows, currency) {
  const row = rows[params?.[0]?.dataIndex];
  if (!row) return "";
  return `<strong>${escapeHtml(row.displayPeriod || row.period)}</strong><br/>快照日：${escapeHtml(row.date)}<br/>TTM 总营收：${moneyText(row.revenue, currency)}<br/>总市值：${moneyText(row.marketCap, currency)}${row.marketCapEstimated ? "（指数点位推算）" : ""}<br/>聚合 P/S：${ratioText(row.aggregatePs)}<br/>营收覆盖：${percentText(row.revenueCoverage)}`;
}

function peHistoryTooltip(params, rows) {
  const row = rows[params?.[0]?.dataIndex];
  if (!row) return "";
  return `<strong>${escapeHtml(row.displayPeriod || row.period)}</strong><br/>数据日：${escapeHtml(row.date || "--")}<br/>TTM PE：${ratioText(row.pe)}${row.estimated ? "（估算）" : ""}`;
}

function renderEmptyHistoryChart(message) {
  if (!window.echarts) return;
  historyChart ||= window.echarts.init($("#index-history-chart"));
  historyChart.clear();
  historyChart.setOption({
    graphic: {
      type: "text",
      left: "center",
      top: "middle",
      style: { text: message, fill: "#718096", font: "15px sans-serif", textAlign: "center" }
    }
  });
}

function renderHistory(historyPayload) {
  const rows = historyRows(historyPayload);
  const currency = historyPayload.currency;
  const unit = currency === "CNY" ? "万亿元" : "万亿美元";
  const isPeHistory = historyPayload.metricMode === "pe";
  const isCurrentPeOnly = historyPayload.metricMode === "current-pe-only";
  const warning = historyPayload.compositionMode === "current-basket" || isCurrentPeOnly;
  $("#index-history-title").textContent = isPeHistory
    ? `${historyPayload.name}：历史 TTM PE`
    : isCurrentPeOnly
      ? `${historyPayload.name}：当前 PE`
      : `${historyPayload.name}：总市值与 TTM 总营收`;
  $("#index-history-composition").textContent = `${historyPayload.compositionLabel} · ${historyPayload.startPeriod || "--"} 至 ${historyPayload.endPeriod || "--"}`;
  $("#index-history-composition").classList.toggle("warning", warning);
  $("#index-history-status").innerHTML = `${escapeHtml(historyPayload.note || "")}${historyPayload.sourceUrl ? ` · <a href="${escapeHtml(historyPayload.sourceUrl)}" target="_blank" rel="noreferrer">核对来源</a>` : ""}`;
  $("#index-history-status").className = `index-history-status${warning ? " warning" : ""}`;

  if (isCurrentPeOnly) {
    const current = selectedIndex();
    $("#index-history-head").innerHTML = "<tr><th>指数</th><th>当前聚合 PE</th><th>数据日</th><th>口径</th></tr>";
    $("#index-history-body").innerHTML = `<tr>
      <td><strong>${escapeHtml(historyPayload.name)}</strong><small>${escapeHtml(historyPayload.code)}</small></td>
      <td><strong>${ratioText(current?.aggregatePe)}</strong></td>
      <td>${dateText(current?.dataAsOf)}</td>
      <td>当前成分公司总市值 ÷ TTM 总净利润</td>
    </tr>`;
    renderEmptyHistoryChart("暂无稳定的免费历史 PE 序列\n当前 PE 已列在下方");
    return;
  }

  if (isPeHistory) {
    $("#index-history-head").innerHTML = "<tr><th>期间</th><th>数据日</th><th>TTM PE</th><th>数据状态</th></tr>";
    $("#index-history-body").innerHTML = rows.length ? [...rows].reverse().map((row) => `<tr>
      <td><strong>${escapeHtml(row.displayPeriod || row.period)}</strong></td>
      <td>${escapeHtml(row.date || "--")}</td>
      <td><strong>${ratioText(row.pe)}</strong></td>
      <td>${row.estimated ? "估算" : "已发布"}</td>
    </tr>`).join("") : '<tr><td colspan="4" class="empty-cell">暂无可用历史 PE。</td></tr>';
    if (!window.echarts || !rows.length) {
      renderEmptyHistoryChart("暂无可用历史 PE");
      return;
    }
    historyChart ||= window.echarts.init($("#index-history-chart"));
    historyChart.setOption({
      animationDuration: 350,
      color: ["#1769d2"],
      grid: { left: 18, right: 22, top: 50, bottom: 62, containLabel: true },
      legend: { top: 7, data: ["TTM PE"] },
      tooltip: { trigger: "axis", formatter: (params) => peHistoryTooltip(params, rows) },
      dataZoom: [
        { type: "inside", start: 0, end: 100 },
        { type: "slider", height: 18, bottom: 5, start: 0, end: 100 }
      ],
      xAxis: {
        type: "category",
        data: rows.map((row) => row.displayPeriod || row.period),
        axisLabel: { interval: activeFrequency === "quarterly" ? 3 : 0 }
      },
      yAxis: { type: "value", name: "TTM PE（倍）", scale: true, splitLine: { lineStyle: { color: "#eef1f5" } } },
      series: [{
        name: "TTM PE",
        type: "line",
        symbol: "circle",
        symbolSize: 7,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.08 },
        data: rows.map((row) => finite(row.pe))
      }]
    }, true);
    return;
  }

  $("#index-history-head").innerHTML = "<tr><th>期间</th><th>快照日</th><th>TTM 总营收</th><th>总市值</th><th>聚合 P/S</th><th>营收覆盖</th></tr>";
  $("#index-history-body").innerHTML = rows.length ? [...rows].reverse().map((row) => `<tr>
    <td><strong>${escapeHtml(row.displayPeriod || row.period)}</strong></td>
    <td>${escapeHtml(row.date || "--")}</td>
    <td>${moneyText(row.revenue, currency)}</td>
    <td>${moneyText(row.marketCap, currency)}${row.marketCapEstimated ? `<small>按 ${escapeHtml(row.marketCapAnchorPeriod || "相邻季度")} 与指数点位推算</small>` : ""}</td>
    <td>${ratioText(row.aggregatePs)}</td>
    <td>${percentText(row.revenueCoverage)}<small>营收 ${row.revenueCompanyCount ?? row.companyCount}/${row.componentCount} 家</small></td>
  </tr>`).join("") : '<tr><td colspan="6" class="empty-cell">暂无可用历史数据。</td></tr>';

  if (!window.echarts || !rows.length) {
    renderEmptyHistoryChart("暂无可用历史数据");
    return;
  }
  historyChart ||= window.echarts.init($("#index-history-chart"));
  historyChart.setOption({
    animationDuration: 350,
    color: ["#1769d2", "#d64545"],
    grid: { left: 18, right: 22, top: 50, bottom: 62, containLabel: true },
    legend: { top: 7, data: ["TTM 总营收", "总市值"] },
    tooltip: { trigger: "axis", formatter: (params) => historyTooltip(params, rows, currency) },
    dataZoom: [
      { type: "inside", start: 0, end: 100 },
      { type: "slider", height: 18, bottom: 5, start: 0, end: 100 }
    ],
    xAxis: {
      type: "category",
      data: rows.map((row) => row.displayPeriod || row.period),
      axisLabel: { interval: activeFrequency === "quarterly" ? 3 : 0, rotate: 0 }
    },
    yAxis: [
      { type: "value", name: `总营收（${unit}）`, splitLine: { lineStyle: { color: "#eef1f5" } } },
      { type: "value", name: `总市值（${unit}）`, splitLine: { show: false } }
    ],
    series: [
      {
        name: "TTM 总营收",
        type: "bar",
        barMaxWidth: 28,
        data: rows.map((row) => finite(row.revenue) == null ? null : finite(row.revenue) / 1e12),
        itemStyle: { borderRadius: [4, 4, 0, 0] }
      },
      {
        name: "总市值",
        type: "line",
        yAxisIndex: 1,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2.5 },
        data: rows.map((row) => finite(row.marketCap) == null ? null : finite(row.marketCap) / 1e12)
      }
    ]
  }, true);
}

async function loadSelectedHistory(force = false) {
  const index = selectedIndex();
  if (!index) return;
  const requestKey = index.key;
  $("#index-history-title").textContent = index.region === "us" ? `${index.name}：PE` : `${index.name}：总市值与 TTM 总营收`;
  $("#index-history-composition").textContent = index.region === "us" ? "正在核对指数级 PE 数据源" : "正在核对季度快照与成分口径";
  $("#index-history-status").className = "index-history-status";
  $("#index-history-status").textContent = index.region === "us"
    ? "正在读取指数级 PE；若没有稳定免费历史序列，将只展示当前 PE…"
    : "正在汇总 2018 年至今的季度末历史快照…";
  $("#index-history-body").innerHTML = '<tr><td colspan="6" class="empty-cell">正在读取历史数据。</td></tr>';
  try {
    let historyPayload = !force ? historyCache.get(requestKey) : null;
    if (!historyPayload) {
      historyPayload = await fetchJson(`/api/index-dashboard/history?key=${encodeURIComponent(requestKey)}${force ? "&force=1" : ""}`);
      historyCache.set(requestKey, historyPayload);
    }
    if (selectedKey !== requestKey) return;
    renderHistory(historyPayload);
  } catch (error) {
    if (selectedKey !== requestKey) return;
    $("#index-history-status").className = "index-history-status error";
    $("#index-history-status").textContent = error.message || "历史序列加载失败";
    $("#index-history-body").innerHTML = '<tr><td colspan="6" class="empty-cell">历史序列暂不可用。</td></tr>';
  }
}

function renderMethodology() {
  const items = Object.values(payload?.methodology || {});
  $("#index-methodology-list").innerHTML = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("#index-source-links").innerHTML = (payload?.sources || []).map((source) => `<a href="${escapeHtml(source.url)}" target="_blank" rel="noreferrer">${escapeHtml(source.name)}</a>`).join("");
}

function renderAll() {
  const okCount = successfulIndices().length;
  $("#index-dashboard-freshness").textContent = `生成于 ${formatDateTime(payload.generatedAt)} · ${payload.cache === "hit" ? "缓存" : "最新抓取"}`;
  $("#index-dashboard-subtitle").textContent = `已汇总 ${okCount}/${payload.indices.length} 个指数；A股查看总营收与总市值，美股优先展示指数级 PE`;
  renderSelected();
  renderComparisonTable();
  renderMethodology();
}

async function loadDashboard(force = false) {
  const button = $("#refresh-index-dashboard");
  button.disabled = true;
  setStatus("#index-dashboard-status", force ? "正在刷新指数成分、估值与 TTM 财务快照…" : "正在读取指数看板…");
  try {
    payload = await fetchJson(`/api/index-dashboard${force ? "?force=1" : ""}`);
    renderAll();
    await loadSelectedHistory(force);
    const failed = payload.indices.filter((index) => index.status !== "ok");
    setStatus(
      "#index-dashboard-status",
      failed.length ? `${failed.map((index) => index.name).join("、")} 暂不可用，其余指数已更新。` : "",
      failed.length ? "warning" : ""
    );
  } catch (error) {
    setStatus("#index-dashboard-status", error.message || "指数看板加载失败", "error");
  } finally {
    button.disabled = false;
  }
}

export function initIndices() {
  $("#refresh-index-dashboard").addEventListener("click", () => loadDashboard(true));
  document.querySelectorAll("[data-index-region]").forEach((button) => {
    button.addEventListener("click", () => {
      activeRegion = button.dataset.indexRegion;
      document.querySelectorAll("[data-index-region]").forEach((item) => item.classList.toggle("active", item === button));
      const selected = selectedIndex();
      if (activeRegion !== "all" && selected?.region !== activeRegion) {
        selectedKey = successfulIndices().find((index) => index.region === activeRegion)?.key || selectedKey;
      }
      renderSelected();
      renderComparisonTable();
      loadSelectedHistory(false);
    });
  });
  document.querySelectorAll("[data-index-frequency]").forEach((button) => {
    button.addEventListener("click", () => {
      activeFrequency = button.dataset.indexFrequency;
      document.querySelectorAll("[data-index-frequency]").forEach((item) => item.classList.toggle("active", item === button));
      const current = historyCache.get(selectedKey);
      if (current) renderHistory(current);
    });
  });
  window.addEventListener("resize", () => {
    historyChart?.resize();
  });
  loadDashboard(false);
}
