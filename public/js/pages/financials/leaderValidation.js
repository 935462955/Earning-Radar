import { $, escapeHtml } from "../../core/dom.js";

function list(items = [], emptyText = "暂无") {
  const values = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!values.length) return `<p class="muted">${escapeHtml(emptyText)}</p>`;
  return `<ul>${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function safeItems(items = []) {
  return Array.isArray(items) ? items.filter(Boolean) : [];
}

function scoreClass(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "muted";
  if (number >= 78) return "good";
  if (number >= 60) return "watch";
  if (number >= 45) return "muted";
  return "bad";
}

function statusClass(status, score) {
  if (/不通过|先排雷/.test(status || "")) return "bad";
  if (/缺证据|待验证/.test(status || "")) return "muted";
  if (/部分/.test(status || "")) return "watch";
  return scoreClass(score);
}

function renderCheck(item = {}) {
  const cls = statusClass(item.status, item.score);
  const evidenceCount = safeItems(item.evidence).length;
  const missingCount = safeItems(item.missingEvidence).length;
  const riskCount = safeItems(item.risks).length;
  return `<article class="leader-check-card ${cls}">
    <div class="leader-check-head">
      <div>
        <span class="leader-status-pill">${escapeHtml(item.status || "待验证")}</span>
        <h3>${escapeHtml(item.label || item.key || "验证项")}</h3>
      </div>
      <strong class="leader-check-score">${Number.isFinite(Number(item.score)) ? Math.round(Number(item.score)) : "--"}</strong>
    </div>
    <p class="leader-check-summary">${escapeHtml(item.summary || "")}</p>
    <div class="leader-check-meta">
      <span>证据 ${evidenceCount}</span>
      <span class="${missingCount ? "watch" : "good"}">缺口 ${missingCount}</span>
      ${riskCount ? `<span class="bad">风险 ${riskCount}</span>` : ""}
    </div>
    <details class="leader-check-collapse">
      <summary>证据与缺口</summary>
      <div class="leader-check-detail">
        <h4>已有证据</h4>
        ${list(item.evidence, "暂无直接证据。")}
        <h4>自动补证后仍缺/待验证</h4>
        ${list(item.missingEvidence, "暂无明显缺口。")}
        ${
          Array.isArray(item.risks) && item.risks.length
            ? `<h4>风险</h4>${list(item.risks)}`
            : ""
        }
      </div>
    </details>
  </article>`;
}

export function renderFinancialLeaderValidation(payload = {}) {
  const panel = $("#financial-leader-validation");
  if (!panel) return;
  const validation = payload.leaderValidation;
  if (!validation) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  const checks = Array.isArray(validation.checks) ? validation.checks : [];
  const redFlags = safeItems(validation.redFlags).length ? safeItems(validation.redFlags) : safeItems(validation.killSwitches);
  const followUps = safeItems(validation.watchItems).length ? validation.watchItems : validation.missingEvidence;
  const sourceLabel = validation.sourceLabel || validation.sourceMode || "";
  panel.innerHTML = `<div class="leader-validation-header">
    <div>
      <span>${escapeHtml(validation.framework || "七项验证")}</span>
      <h2>${escapeHtml(validation.level || "待验证")}</h2>
      <p>${escapeHtml(validation.summary || "")}</p>
      ${sourceLabel ? `<small>${escapeHtml(sourceLabel)}</small>` : ""}
    </div>
    <strong class="leader-total-score ${scoreClass(validation.score)}">${Number.isFinite(Number(validation.score)) ? Math.round(Number(validation.score)) : "--"}</strong>
  </div>
  <div class="leader-check-grid">
    ${checks.map(renderCheck).join("")}
  </div>
  <div class="leader-validation-bottom">
    <div class="leader-bottom-card ${redFlags.length ? "bad" : ""}">
      <h3>排雷红线</h3>
      ${list(redFlags, "暂未触发硬性排雷项。")}
    </div>
    <div class="leader-bottom-card">
      <h3>下一步补证</h3>
      ${list(followUps, "暂无补证项。")}
    </div>
  </div>
  ${validation.methodology ? `<p class="leader-methodology">${escapeHtml(validation.methodology)}</p>` : ""}`;
}
