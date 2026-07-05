import { $, escapeHtml } from "../../core/dom.js";
import { pct } from "../../core/format.js";
import {
  financialDisplayPoints,
  financialMetricMap,
  financialValue,
  formatFinancialValue,
  pointLabel,
  yoyValue
} from "./helpers.js";

export function renderFinancialCards(payload) {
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

export function renderFinancialTable(payload, points) {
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

export function renderFinancialMethod(payload) {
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
