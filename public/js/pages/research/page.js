import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import { renderAiSection } from "../../core/render.js";
import { state } from "../../core/state.js";

function researchSourceStatusLabel(status) {
  return {
    ok: "已抓取正文",
    partial: "搜索摘要",
    empty: "无正文",
    failed: "失败"
  }[status] || status || "--";
}

function researchSourceStatusClass(status) {
  if (status === "ok") return "good";
  if (status === "failed" || status === "empty") return "bad";
  return "muted";
}

function researchList(items) {
  if (!Array.isArray(items) || !items.length) return '<p class="muted">暂无明确证据。</p>';
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function researchScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  return Math.round(number);
}

function researchSourceImpactText(source = {}) {
  const parts = [];
  if (source.sourceKind) parts.push(source.sourceKind);
  const impactScore = Number(source.impactScore);
  if (Number.isFinite(impactScore)) parts.push(`影响力 ${Math.round(impactScore)}`);
  if (Array.isArray(source.impactReasons) && source.impactReasons.length) {
    parts.push(source.impactReasons.slice(0, 3).join(" / "));
  }
  return parts.join(" · ");
}

function renderResearchSources(sources = []) {
  if (!sources.length) return "";
  return `<section class="research-source-panel">
    <div class="ai-evidence-title">
      <h3>资料覆盖</h3>
      <span>${sources.length} 个来源</span>
    </div>
    <div class="research-source-grid">
      ${sources
        .map(
          (source) => {
            const impactText = researchSourceImpactText(source);
            return `<div class="research-source-item">
              <strong>${escapeHtml(source.title || source.url || "未命名来源")}</strong>
              <span class="${researchSourceStatusClass(source.status)}">${escapeHtml(researchSourceStatusLabel(source.status))}</span>
              ${impactText ? `<small class="research-impact">${escapeHtml(impactText)}</small>` : ""}
              ${source.url ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noreferrer">来源</a>` : ""}
              <small>${escapeHtml(source.reason || `${source.charCount || 0} 字符`)}</small>
            </div>`;
          }
        )
        .join("")}
    </div>
  </section>`;
}

function renderResearchIndustry(item) {
  return `<article class="research-card">
    <div class="research-card-header">
      <div>
        <h3>${escapeHtml(item.industry || "未命名行业")}</h3>
        <p>${escapeHtml(item.trend || "")}</p>
      </div>
      <span class="research-score">${researchScore(item.heatScore)}</span>
    </div>
    <div class="research-meta-row">
      <span>${escapeHtml(item.confidence || "待验证")}</span>
      ${(item.relatedTargets || []).slice(0, 5).map((target) => `<span>${escapeHtml(target)}</span>`).join("")}
    </div>
    <div class="research-card-body">
      <h4>证据</h4>
      ${researchList(item.evidence)}
      <h4>驱动</h4>
      ${researchList(item.drivers)}
      <h4>风险</h4>
      ${researchList(item.risks)}
    </div>
  </article>`;
}

function renderResearchTarget(item) {
  return `<article class="research-card target-card">
    <div class="research-card-header">
      <div>
        <h3>${escapeHtml(item.name || item.symbol || "未命名标的")}</h3>
        <p>${escapeHtml([item.symbol, item.market, item.industry].filter(Boolean).join(" · "))}</p>
      </div>
      <span class="research-score">${researchScore(item.score)}</span>
    </div>
    <p class="research-logic">${escapeHtml(item.logic || "")}</p>
    <div class="research-card-body">
      <h4>证据</h4>
      ${researchList(item.evidence)}
      <h4>风险</h4>
      ${researchList(item.risks)}
    </div>
    ${
      Array.isArray(item.sourceUrls) && item.sourceUrls.length
        ? `<div class="research-links">${item.sourceUrls
            .slice(0, 4)
            .map((url, index) => `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">来源 ${index + 1}</a>`)
            .join("")}</div>`
        : ""
    }
  </article>`;
}

function renderResearchResult(payload) {
  const panel = $("#research-result");
  if (!panel) return;
  if (payload.status === "loading") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型研报汇总</span>
          <h2>${payload.autoDiscover ? "正在自动搜索高影响力资料..." : "正在抓取资料并分析..."}</h2>
        </div>
      </div>
      <p class="muted">${
        payload.autoDiscover
          ? "系统会先按专业来源、近期性、研报特征和搜索排序筛选资料，再抓取靠前来源正文或 PDF。"
          : "会优先使用链接正文；抓不到正文的来源会保留为失败项或搜索摘要线索。"
      }</p>
    </section>`;
    return;
  }
  if (payload.status === "error") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型研报汇总</span>
          <h2>分析失败</h2>
        </div>
        <button class="secondary-button" id="rerun-research" type="button">重试</button>
      </div>
      <p class="bad">${escapeHtml(payload.message || "调用失败")}</p>
      ${renderResearchSources(payload.sources || [])}
    </section>`;
    $("#rerun-research")?.addEventListener("click", () => loadResearchAnalysis(true, { autoDiscover: Boolean(payload.autoDiscover) }));
    return;
  }
  if (payload.status === "disabled") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型研报汇总</span>
          <h2>未启用</h2>
        </div>
      </div>
      <p>${escapeHtml(payload.message || "未配置大模型。")}</p>
      <code class="setup-line">${escapeHtml(payload.setup || "")}</code>
    </section>`;
    return;
  }
  const analysis = payload.analysis || {};
  const providerLabel = payload.provider === "codex" ? "Codex" : payload.provider === "openai" ? "OpenAI" : "AI";
  const cacheLabel = payload.cache === "hit" ? "缓存" : "新分析";
  const title = payload.focus || (payload.autoDiscover ? "自动发现资料" : "综合资料");
  panel.innerHTML = `<section class="ai-analysis-card research-result-card">
    <div class="ai-analysis-header">
      <div>
        <span>大模型研报汇总</span>
        <h2>${escapeHtml(title)}</h2>
      </div>
      <div class="ai-analysis-actions">
        <small>${providerLabel} · ${escapeHtml(payload.model || "")} · ${cacheLabel} · ${escapeHtml(formatDateTime(payload.generatedAt))}</small>
        <button class="secondary-button" id="rerun-research" type="button">重新分析</button>
      </div>
    </div>
    <p class="ai-summary">${escapeHtml(analysis.summary || "")}</p>
    ${payload.discoveryNote ? `<p class="ai-data-quality">${escapeHtml(payload.discoveryNote)}</p>` : ""}
    ${renderResearchSources(payload.sources || [])}
    <div class="ai-analysis-section">
      <h3>市场共振信号</h3>
      ${researchList(analysis.marketView)}
      ${researchList(analysis.crossSignals)}
    </div>
    <div class="research-section-title">
      <h2>景气行业</h2>
      <span>${(analysis.hotIndustries || []).length} 个</span>
    </div>
    <div class="research-card-grid">
      ${(analysis.hotIndustries || []).map(renderResearchIndustry).join("") || '<div class="empty-cell">暂无明确景气行业。</div>'}
    </div>
    <div class="research-section-title">
      <h2>相关标的</h2>
      <span>${(analysis.targets || []).length} 个</span>
    </div>
    <div class="research-card-grid">
      ${(analysis.targets || []).map(renderResearchTarget).join("") || '<div class="empty-cell">暂无明确标的。</div>'}
    </div>
    <div class="ai-analysis-grid">
      ${renderAiSection("证据缺口", analysis.evidenceGaps)}
      ${renderAiSection("风险与反证", analysis.risks)}
      ${renderAiSection("后续跟踪", analysis.watchItems)}
    </div>
    <p class="ai-disclaimer">${escapeHtml(analysis.disclaimer || "本页面只做资料归纳，不构成投资建议。")}</p>
  </section>`;
  $("#rerun-research")?.addEventListener("click", () => loadResearchAnalysis(true, { autoDiscover: Boolean(payload.autoDiscover) }));
}

function researchInputPayload(autoDiscover = false) {
  return {
    urls: $("#research-urls")?.value || "",
    text: $("#research-text")?.value || "",
    focus: $("#research-focus")?.value || "",
    autoDiscover
  };
}

async function loadResearchAnalysis(force = false, options = {}) {
  const button = $("#analyze-research");
  const discoverButton = $("#discover-research");
  const refreshButton = $("#refresh-research");
  let autoDiscover = options.autoDiscover === true;
  let payload = researchInputPayload(autoDiscover);
  if (!payload.urls.trim() && !payload.text.trim() && !payload.focus.trim()) {
    autoDiscover = true;
    payload = researchInputPayload(true);
  }
  [button, discoverButton, refreshButton].forEach((item) => {
    if (!item) return;
    item.disabled = true;
    item.classList.add("loading");
  });
  if (button) button.textContent = force ? "重新分析中" : "分析中";
  if (discoverButton) discoverButton.textContent = force ? "重新搜索中" : "搜索中";
  setStatus(
    "#research-status",
    autoDiscover
      ? force
        ? "正在强制刷新搜索结果、抓取专业资料并调用大模型..."
        : "正在自动搜索近期专业资料、抓取正文并调用大模型..."
      : force
        ? "正在刷新资料并调用大模型..."
        : "正在读取资料并调用大模型..."
  );
  renderResearchResult({ status: "loading", autoDiscover });
  try {
    const result = await fetchJson(`/api/research/analyze${force ? "?force=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    state.researchAnalysis = result;
    renderResearchResult(result);
    if (result.status === "ok") {
      setStatus(
        "#research-status",
        `完成：${result.usableSourceCount || 0}/${result.sourceCount || 0} 个来源可用${
          result.autoDiscover ? `，自动抓取 ${result.discoveredSourceCount || 0} 个来源` : ""
        }，${result.cache === "hit" ? "命中缓存" : "已生成新分析"}。`,
        "ok"
      );
    } else {
      setStatus("#research-status", result.message || "分析未完成。", result.status === "disabled" ? "" : "error");
    }
  } catch (error) {
    renderResearchResult({ status: "error", message: error.message });
    setStatus("#research-status", `分析失败：${error.message}`, "error");
  } finally {
    [button, discoverButton, refreshButton].forEach((item) => {
      if (!item) return;
      item.disabled = false;
      item.classList.remove("loading");
    });
    if (button) button.textContent = "AI 汇总";
    if (discoverButton) discoverButton.textContent = "自动搜研报";
  }
}

export function initResearch() {
  $("#analyze-research")?.addEventListener("click", () => loadResearchAnalysis(false));
  $("#discover-research")?.addEventListener("click", () => loadResearchAnalysis(false, { autoDiscover: true }));
  $("#refresh-research")?.addEventListener("click", () => loadResearchAnalysis(true, { autoDiscover: true }));
}
