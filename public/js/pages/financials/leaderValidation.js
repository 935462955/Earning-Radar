import { $, escapeHtml } from "../../core/dom.js";

function list(items = [], emptyText = "暂无") {
  const values = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!values.length) return `<p class="muted">${escapeHtml(emptyText)}</p>`;
  return `<ul>${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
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
  return `<article class="leader-check-card ${cls}">
    <div class="leader-check-head">
      <div>
        <span>${escapeHtml(item.status || "待验证")}</span>
        <h3>${escapeHtml(item.label || item.key || "验证项")}</h3>
      </div>
      <strong>${Number.isFinite(Number(item.score)) ? Math.round(Number(item.score)) : "--"}</strong>
    </div>
    <p>${escapeHtml(item.summary || "")}</p>
    <details>
      <summary>证据与缺口</summary>
      <div class="leader-check-detail">
        <h4>已有证据</h4>
        ${list(item.evidence, "暂无直接证据。")}
        <h4>待补证据</h4>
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
  panel.innerHTML = `<div class="leader-validation-header">
    <div>
      <span>${escapeHtml(validation.framework || "七项验证")}</span>
      <h2>${escapeHtml(validation.level || "待验证")}</h2>
      <p>${escapeHtml(validation.summary || "")}</p>
    </div>
    <strong class="leader-total-score ${scoreClass(validation.score)}">${Number.isFinite(Number(validation.score)) ? Math.round(Number(validation.score)) : "--"}</strong>
  </div>
  <div class="leader-check-grid">
    ${checks.map(renderCheck).join("")}
  </div>
  <div class="leader-validation-bottom">
    <div class="leader-bottom-card ${Array.isArray(validation.killSwitches) && validation.killSwitches.length ? "bad" : ""}">
      <h3>排雷红线</h3>
      ${list(validation.killSwitches, "结构化财务里暂未触发硬性排雷项。")}
    </div>
    <div class="leader-bottom-card">
      <h3>下一步补证</h3>
      ${list(validation.watchItems || validation.missingEvidence, "暂无补证项。")}
    </div>
  </div>
  ${validation.methodology ? `<p class="leader-methodology">${escapeHtml(validation.methodology)}</p>` : ""}`;
}
