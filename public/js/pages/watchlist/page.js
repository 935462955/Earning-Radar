import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime, pctPoint, pct } from "../../core/format.js";
import { financialsUrl } from "../../core/market.js";
import { primaryStockUrl, stockLinksHtml } from "../../core/stockLinks.js";
import { readWatchlist, removeWatchlistItem } from "../../core/watchlist.js";
import {
  announcementPreviewCell,
  announcementReactionCell,
  metricGrowthCell,
  metricQoqLine,
  nextEarningsCell,
  rowSignalChips
} from "../ranking/cells.js";

function marketLabel(market) {
  return market === "cn" ? "A股" : market === "hk" ? "港股" : "美股";
}

function addedMeta(item) {
  const source = item.sources?.[0] || {};
  return [source.label || "自选", item.updatedAt ? `更新 ${formatDateTime(item.updatedAt)}` : ""]
    .filter(Boolean)
    .join(" · ");
}

function deleteButton(item) {
  return `<button class="watchlist-remove-button" type="button" data-watchlist-remove="${escapeHtml(
    item.key
  )}">删除</button>`;
}

function reasonsHtml(row) {
  return row?.reasons?.length
    ? `<div class="reasons">${row.reasons.map(escapeHtml).join(" · ")}</div>`
    : "";
}

function marginCell(row) {
  const metrics = row?.metrics || {};
  const margin = [
    metrics.grossMarginDelta != null ? `毛 ${pctPoint(metrics.grossMarginDelta)}` : "",
    metrics.operatingMarginDelta != null ? `营 ${pctPoint(metrics.operatingMarginDelta)}` : ""
  ]
    .filter(Boolean)
    .join(" / ");
  return margin || '<span class="muted">--</span>';
}

function disclosureTimingHtml(row) {
  const disclosureTiming = row?.filing?.disclosureTiming || {};
  if (!disclosureTiming.label || disclosureTiming.label === "未知") return "";
  return `<div class="muted">公告 ${escapeHtml(disclosureTiming.time || "")} ${escapeHtml(disclosureTiming.label)}</div>`;
}

function snapshotMetricCell(snapshot, key) {
  const metric = snapshot?.metrics?.[key];
  if (!metric) return '<span class="muted">--</span>';
  const growthClass = metric.yoy == null ? "muted" : metric.yoy >= 0 ? "good" : "bad";
  return `<strong>${escapeHtml(metric.display || "--")}</strong>
    <div class="${growthClass}">同比 ${metric.yoy == null ? "--" : pct(metric.yoy)}</div>`;
}

function renderRankingItemRow(item, index) {
  const row = item.rowData || {};
  const market = item.market || row.market || "us";
  const metrics = row.metrics || {};
  return `<tr class="${row.highlight ? "is-hot" : ""}">
    <td class="rank-cell">${index + 1}</td>
    <td>
      <div class="company-cell">
        <a href="${escapeHtml(primaryStockUrl(row, market))}" target="_blank" rel="noreferrer">${escapeHtml(row.symbol || item.symbol)}</a>
        <span class="manual-badge">${escapeHtml(marketLabel(market))}</span>
        ${row.highlight ? '<span class="hot-badge">高景气</span>' : ""}
      </div>
      <div class="muted">${escapeHtml(row.name || item.name || "")}</div>
      <div class="muted">${escapeHtml(addedMeta(item))}</div>
    </td>
    <td>
      <div class="score-bar" style="--score:${Number(row.score || 0)}">
        <strong>${escapeHtml(row.score ?? "--")}</strong>
      </div>
      ${reasonsHtml(row)}
    </td>
    <td>
      <div>${escapeHtml(row.filing?.form || "--")} · ${escapeHtml(row.filing?.reportDate || "--")}</div>
      <div class="muted">提交 ${escapeHtml(row.filing?.filingDate || "--")}</div>
      ${disclosureTimingHtml(row)}
    </td>
    <td>${nextEarningsCell(row.nextEarnings)}</td>
    <td>${announcementPreviewCell(row.announcementPreview)}</td>
    <td>${announcementReactionCell(row.announcementReaction)}</td>
    <td>${metricGrowthCell(metrics.revenue)}<div class="muted">${escapeHtml(metrics.revenue?.current?.display || "")}</div></td>
    <td>${metricGrowthCell(metrics.netIncome)}<div class="muted">${escapeHtml(metrics.netIncome?.current?.display || "")}</div>${metricQoqLine(metrics.netIncome)}</td>
    <td>${marginCell(row)}</td>
    <td><div class="signal-list">${rowSignalChips(row)}</div></td>
    <td class="link-cell">
      ${stockLinksHtml(row, market)}
      ${row.filing?.url ? `<a href="${escapeHtml(row.filing.url)}" target="_blank" rel="noreferrer">${row.sourceType === "forecast" ? "预告" : "财报"}</a>` : ""}
      <a href="${escapeHtml(financialsUrl(row.symbol || item.symbol, market, row.name || item.name))}" target="_blank" rel="noreferrer">财务分析</a>
      ${deleteButton(item)}
    </td>
  </tr>`;
}

function renderFinancialItemRow(item, index) {
  const market = item.market || "us";
  const snapshot = item.financialSnapshot || {};
  return `<tr>
    <td class="rank-cell">${index + 1}</td>
    <td>
      <div class="company-cell">
        <a href="${escapeHtml(primaryStockUrl(item, market))}" target="_blank" rel="noreferrer">${escapeHtml(item.symbol)}</a>
        <span class="manual-badge">${escapeHtml(marketLabel(market))}</span>
      </div>
      <div class="muted">${escapeHtml(item.name || "")}</div>
      <div class="muted">${escapeHtml(addedMeta(item))}</div>
    </td>
    <td>
      <span class="watchlist-source-badge">财务页</span>
      <div class="muted">${escapeHtml(snapshot.source || "")}</div>
    </td>
    <td>
      <div>${escapeHtml(snapshot.latestPeriod || "--")}</div>
      <div class="muted">${escapeHtml(snapshot.latestDate || "")}</div>
    </td>
    <td><span class="muted">--</span></td>
    <td><span class="muted">--</span></td>
    <td><span class="muted">--</span></td>
    <td>${snapshotMetricCell(snapshot, "revenue")}</td>
    <td>${snapshotMetricCell(snapshot, "netIncome")}</td>
    <td><span class="muted">--</span></td>
    <td><span class="muted">--</span></td>
    <td class="link-cell">
      ${stockLinksHtml(item, market)}
      <a href="${escapeHtml(financialsUrl(item.symbol, market, item.name))}" target="_blank" rel="noreferrer">财务分析</a>
      ${deleteButton(item)}
    </td>
  </tr>`;
}

function renderWatchlist() {
  const items = readWatchlist();
  const body = $("#watchlist-body");
  const count = items.length;
  $("#watchlist-count").textContent = String(count);
  $("#watchlist-us-count").textContent = String(items.filter((item) => item.market === "us").length);
  $("#watchlist-cn-count").textContent = String(items.filter((item) => item.market === "cn").length);
  $("#watchlist-hot-count").textContent = String(items.filter((item) => item.highlight || item.rowData?.highlight).length);
  $("#watchlist-subtitle").textContent = count ? `${count} 个自选标的，按最近加入或更新排序` : "暂无自选标的";

  if (!items.length) {
    body.innerHTML = '<tr><td colspan="12" class="empty-cell">还没有自选标的。可以在榜单或财务分析页点击“添加到自选”。</td></tr>';
    setStatus("#watchlist-status", "等待添加自选。");
    return;
  }
  body.innerHTML = items
    .map((item, index) => (item.rowData ? renderRankingItemRow(item, index) : renderFinancialItemRow(item, index)))
    .join("");
  setStatus("#watchlist-status", `完成：已读取 ${count} 个自选标的。`, "ok");
}

async function handleWatchlistClick(event) {
  const button = event.target.closest("[data-watchlist-remove]");
  if (!button) return;
  const key = button.dataset.watchlistRemove;
  try {
    const removed = await removeWatchlistItem(key);
    renderWatchlist();
    if (removed) setStatus("#watchlist-status", "已删除该自选标的。", "ok");
  } catch (error) {
    renderWatchlist();
    setStatus("#watchlist-status", `删除失败：${error.message}`, "error");
  }
}

export function initWatchlist() {
  $("#watchlist-body")?.addEventListener("click", handleWatchlistClick);
  window.addEventListener("storage", renderWatchlist);
  renderWatchlist();
}
