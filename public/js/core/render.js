import { escapeHtml } from "./dom.js";

export function renderListHtml(items, emptyText = "暂无明确结论。") {
  if (!items?.length) return `<p class="muted">${escapeHtml(emptyText)}</p>`;
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

export function renderAiSection(title, items, emptyText = "暂无明确结论。") {
  return `<div class="ai-analysis-section">
    <h3>${escapeHtml(title)}</h3>
    ${renderListHtml(items, emptyText)}
  </div>`;
}
