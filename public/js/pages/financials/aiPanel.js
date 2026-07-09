import { $, escapeHtml } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";
import { renderAiSection as renderFinancialAiSection, renderListHtml } from "../../core/render.js";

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

function renderGapReview(payload = {}) {
  const review = payload.gapReview || payload.analysis?.gapReview;
  const rounds = Array.isArray(payload.gapRounds) ? payload.gapRounds : [];
  if (!review && !rounds.length) return "";
  return `<div class="ai-gap-review">
    <div class="ai-gap-review-head">
      <div>
        <h3>AI 缺口复核与补证</h3>
        <p>${escapeHtml(review?.summary || (rounds.length ? `已执行 ${rounds.length} 轮补证。` : "暂无补证复核。"))}</p>
      </div>
      <span>${escapeHtml(review?.status || (rounds.length ? "supplemented" : "none"))}</span>
    </div>
    ${
      rounds.length
        ? `<div class="ai-gap-rounds">
          ${rounds
            .map(
              (round) => `<div class="ai-gap-round">
                <strong>第 ${escapeHtml(round.round || "")} 轮 · ${escapeHtml(round.supplementStatus || round.status || "")}</strong>
                <p>${escapeHtml(round.summary || "")}</p>
                <small>查询 ${escapeHtml((round.queries || []).length)} 条 · 结果 ${escapeHtml(round.resultCount || 0)} 条 · 正文 ${escapeHtml(round.fetchedDocumentCount || 0)} 个</small>
              </div>`
            )
            .join("")}
        </div>`
        : ""
    }
    <div class="ai-gap-columns">
      <div>
        <h4>已补证</h4>
        ${renderListHtml(review?.filledGaps || [])}
      </div>
      <div>
        <h4>仍缺</h4>
        ${renderListHtml(review?.remainingGaps || [])}
      </div>
      <div>
        <h4>下一轮查询</h4>
        ${renderListHtml(review?.nextQueries || [])}
      </div>
    </div>
  </div>`;
}

function bindRerunButton(onRerun) {
  $("#rerun-financial-ai")?.addEventListener("click", () => onRerun?.(true));
}

export function renderFinancialAiPanel(payload, { onRerun } = {}) {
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
    bindRerunButton(onRerun);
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
    ${renderGapReview(payload)}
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
  bindRerunButton(onRerun);
}
