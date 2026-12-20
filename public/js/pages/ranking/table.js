import { $, escapeHtml } from "../../core/dom.js";
import { pctPoint } from "../../core/format.js";
import { financialsUrl } from "../../core/market.js";
import { primaryStockUrl, stockLinksHtml } from "../../core/stockLinks.js";
import { isInWatchlist } from "../../core/watchlist.js";
import {
  announcementPreviewCell,
  announcementReactionCell,
  metricGrowthCell,
  metricQoqLine,
  nextEarningsCell,
  rowSignalChips
} from "./cells.js";
import {
  scrollRankingTableToTop,
  sortedRankingRows,
  updateSortIndicators
} from "./sort.js";

function valuationMetricText(metric) {
  if (!metric || !Number.isFinite(Number(metric.value))) return "";
  return `${metric.label} ${Number(metric.value).toFixed(1)}`;
}

function valuationAdjustmentText(value) {
  const number = Number(value || 0);
  return number > 0 ? `+${number}` : String(number);
}

function valuationSummary(row) {
  const valuation = row.valuation;
  if (!valuation) return "";
  const metricText = Object.values(valuation.metrics || {})
    .map(valuationMetricText)
    .filter(Boolean)
    .join(" · ");
  const title = [
    valuation.reason || "",
    valuation.caveat || "",
    valuation.methods?.length ? `方法：${valuation.methods.join("、")}` : "",
    valuation.tradeDate ? `估值日期：${valuation.tradeDate}` : ""
  ].filter(Boolean).join("；");
  return `<div class="valuation-summary ${escapeHtml(valuation.tone || "neutral")}" title="${escapeHtml(title)}">
    <div class="valuation-score-line">
      <span>基本面 ${escapeHtml(String(valuation.baseScore ?? row.baseScore ?? "--"))}</span>
      <strong>估值 ${escapeHtml(valuationAdjustmentText(valuation.adjustment))}</strong>
    </div>
    ${Number(valuation.rawScore) > 100 ? `<small>${escapeHtml(`排序分 ${valuation.rawScore}，综合分按100封顶`)}</small>` : ""}
    <span class="valuation-template">${escapeHtml(valuation.templateLabel || "估值待分类")}</span>
    ${metricText ? `<small>${escapeHtml(metricText)}</small>` : ""}
    <small>${escapeHtml(`置信度 ${valuation.confidence || "低"}${valuation.status === "ok" ? "" : " · 暂不修正"}`)}</small>
  </div>`;
}

export function renderRankingTable(payload, rowsToDisplay, options = {}) {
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
        row.metrics.operatingMarginDelta != null ? `营 ${pctPoint(row.metrics.operatingMarginDelta)}` : "",
        payload.market === "hk" && row.metrics.netMargin != null ? `净 ${(row.metrics.netMargin * 100).toFixed(1)}%` : ""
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
      const watchlistSaved = isInWatchlist(payload.market, row.symbol);
      const productSummary = row.productSummary
        ? `<div class="company-product" title="${escapeHtml(row.productSummary)}">${escapeHtml(row.productSummary)}</div>`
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
          ${productSummary}
        </td>
        <td>
          <div class="score-bar" style="--score:${row.score}">
            <strong>${row.score}</strong>
          </div>
          ${valuationSummary(row)}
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
          ${stockLinksHtml(row, payload.market)}
          <a href="${escapeHtml(row.filing.url)}" target="_blank" rel="noreferrer">${row.sourceType === "forecast" ? "预告" : "财报"}</a>
          ${payload.market === "hk" ? "" : `<a href="${escapeHtml(financialsUrl(row.symbol, payload.market, row.name))}" target="_blank" rel="noreferrer">财务分析</a>`}
          <button
            class="watchlist-add-button"
            type="button"
            data-watchlist-symbol="${escapeHtml(row.symbol)}"
            data-watchlist-rank="${index + 1}"
            ${watchlistSaved ? "disabled" : ""}
          >${watchlistSaved ? "已自选" : "添加到自选"}</button>
        </td>
      </tr>`;
    })
    .join("");

  if (options.scrollToTop) {
    requestAnimationFrame(scrollRankingTableToTop);
  }
}
