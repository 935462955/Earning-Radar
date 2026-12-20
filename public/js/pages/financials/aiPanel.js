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

function classifyEvidenceGap(text = "") {
  const value = String(text || "");
  if (/尚未发布|尚未披露|需等待|半年报|半年度报告|后续季度/i.test(value)) return "pendingDisclosure";
  if (/专属GWh|公司.*未披露|未披露.*产能|良率|利用率|接电率|在线率|单站投资|运营成本|盈利模型/i.test(value)) return "companyUndisclosed";
  if (/搜索失败|抓取失败|未找到|未稳定返回|fetch failed|403/i.test(value)) return "searchFailed";
  return "researchable";
}

function renderClassifiedEvidenceGaps(items = []) {
  const groups = {
    researchable: { label: "可继续查询或估算", items: [] },
    pendingDisclosure: { label: "等待正式披露", items: [] },
    companyUndisclosed: { label: "公司未公开精确数据", items: [] },
    searchFailed: { label: "本轮搜索/抓取未成功", items: [] }
  };
  for (const item of Array.isArray(items) ? items : []) groups[classifyEvidenceGap(item)].items.push(item);
  const sections = Object.values(groups)
    .filter((group) => group.items.length)
    .map((group) => `<div class="ai-gap-classified-group"><strong>${escapeHtml(group.label)}</strong>${renderListHtml(group.items)}</div>`)
    .join("");
  return sections || renderListHtml([], "没有剩余关键缺口。");
}

function gapReviewStatusLabel(status = "") {
  return {
    supplemented_but_remaining_gaps: "已补证，仍有披露边界",
    supplemented: "已完成补证",
    complete: "补证完成",
    no_gaps: "无关键缺口"
  }[status] || status || "待复核";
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
      <span>${escapeHtml(gapReviewStatusLabel(review?.status || (rounds.length ? "supplemented" : "none")))}</span>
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
                ${round.reanalysisMode ? `<small>补证方式：${escapeHtml(round.reanalysisMode)}</small>` : ""}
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
        <h4>证据边界</h4>
        ${renderClassifiedEvidenceGaps(review?.remainingGaps || [])}
      </div>
      <div>
        <h4>可继续查询</h4>
        ${renderListHtml(review?.nextQueries || [])}
      </div>
    </div>
  </div>`;
}

function minesweeperVerdictLabel(verdict) {
  return {
    PASS: "通过",
    WARN: "警示",
    FAIL: "高危",
    SKIP: "待核验"
  }[String(verdict || "").toUpperCase()] || verdict || "--";
}

function minesweeperVerdictClass(verdict) {
  const key = String(verdict || "").toLowerCase();
  if (key === "pass") return "pass";
  if (key === "warn") return "warn";
  if (key === "fail") return "fail";
  return "skip";
}

function minesweeperRiskClass(score) {
  if (score == null) return "unknown";
  if (score >= 46) return "very-high";
  if (score >= 26) return "high";
  if (score >= 11) return "medium";
  return "low";
}

function renderMinesweeper(payload = {}) {
  const minesweeper = payload.analysis?.minesweeper || payload.minesweeper || null;
  if (!minesweeper) return "";
  const rules = Array.isArray(minesweeper.rules) ? minesweeper.rules : [];
  const problemRules = rules.filter((item) => ["WARN", "FAIL"].includes(String(item.verdict || "").toUpperCase()));
  const displayRules = (problemRules.length ? problemRules : rules).slice(0, 12);
  const score = Number.isFinite(Number(minesweeper.riskScore)) ? Number(minesweeper.riskScore) : null;
  return `<div class="ai-minesweeper-card">
    <div class="ai-minesweeper-head">
      <div>
        <span>财报排雷 / Minesweeper</span>
        <h3>${escapeHtml(minesweeper.riskLevel || "--")}</h3>
        <p>${escapeHtml(minesweeper.summary || "已按财报排雷框架做结构化预检。")}</p>
      </div>
      <strong class="${minesweeperRiskClass(score)}">${score == null ? "--" : escapeHtml(String(score))}</strong>
    </div>
    <div class="ai-minesweeper-grid">
      <div>
        <h4>关键雷点</h4>
        ${renderListHtml(minesweeper.keyFindings || [], "暂无 WARN/FAIL 级别雷点。")}
      </div>
      <div>
        <h4>正面通过项</h4>
        ${renderListHtml(minesweeper.positiveSignals || [], "暂无可直接通过的排雷项。")}
      </div>
      <div>
        <h4>仍待核验</h4>
        ${renderListHtml(minesweeper.manualChecks || [], "暂无待核验项。")}
      </div>
    </div>
    ${
      displayRules.length
        ? `<details class="ai-minesweeper-details">
          <summary>查看排雷规则明细</summary>
          <div class="ai-minesweeper-rules">
            ${displayRules
              .map(
                (item) => `<div class="ai-minesweeper-rule">
                  <span class="mine-verdict ${minesweeperVerdictClass(item.verdict)}">${escapeHtml(minesweeperVerdictLabel(item.verdict))}</span>
                  <strong>${escapeHtml(item.id || "")} ${escapeHtml(item.name || "")}</strong>
                  <p>${escapeHtml(item.detail || "")}</p>
                  ${item.evidence?.length ? `<small>证据：${escapeHtml(item.evidence.join("；"))}</small>` : ""}
                  ${item.missingEvidence?.length ? `<small>缺口：${escapeHtml(item.missingEvidence.join("；"))}</small>` : ""}
                </div>`
              )
              .join("")}
          </div>
        </details>`
        : ""
    }
  </div>`;
}

function bindRerunButton(onRerun) {
  $("#rerun-financial-ai")?.addEventListener("click", () => onRerun?.(true));
}

function formatAnalysisDuration(value) {
  const milliseconds = Math.max(0, Number(value) || 0);
  if (milliseconds < 1000) return `${(milliseconds / 1000).toFixed(1)}秒`;
  const seconds = Math.floor(milliseconds / 1000);
  if (seconds < 60) return `${seconds}秒`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}分${String(remainingSeconds).padStart(2, "0")}秒`;
}

function progressDetailText(detail = {}) {
  const labels = {
    periods: "报告期",
    documents: "正文",
    coverage: "资料类别",
    queries: "查询",
    results: "结果",
    gaps: "缺口",
    newDocuments: "新增正文",
    searchResults: "搜索结果",
    adapter: "行业",
    industry: "行业",
    sector: "板块",
    source: "来源",
    provider: "提供方",
    model: "模型",
    modelStage: "阶段",
    modelToolMode: "执行方式",
    researchMode: "补证方式",
    rawResults: "原始结果",
    failedSearches: "搜索失败",
    failedDocuments: "正文失败",
    searchConcurrency: "搜索并发",
    documentConcurrency: "正文并发",
    documentLimit: "正文上限"
  };
  return Object.entries(detail)
    .filter(([key, value]) => {
      if (value === "" || value === null || value === undefined || typeof value === "boolean") return false;
      if (["slowSearches", "slowDocuments", "searchMs", "fetchMs", "filterMs"].includes(key)) return false;
      if (["modelInput", "modelFocus", "modelSearchHints", "modelEvidenceTitles", "modelToolVisibility"].includes(key)) return false;
      if (Array.isArray(value) || typeof value === "object") return false;
      return true;
    })
    .map(([key, value]) => `${labels[key] || key} ${value}`)
    .join(" · ");
}

function renderModelInputStats(input = {}) {
  if (!input || typeof input !== "object") return "";
  const labels = {
    periods: "报告期",
    annualReference: "年度参考",
    evidenceDocuments: "财报/公告正文",
    externalDocuments: "外部正文",
    riskExcerpts: "风险摘录",
    gapSupplementRounds: "补证轮次"
  };
  const rows = Object.entries(labels)
    .map(([key, label]) => [label, input[key]])
    .filter(([, value]) => Number(value) > 0);
  if (!rows.length) return "";
  return `<div class="ai-progress-breakdown model-input">
    ${rows
      .map(([label, value]) => `<span>${escapeHtml(label)} <strong>${escapeHtml(value)}</strong></span>`)
      .join("")}
  </div>`;
}

function renderProgressDetailList(title, items = []) {
  if (!Array.isArray(items) || !items.length) return "";
  return `<div class="ai-progress-detail-list">
    <span>${escapeHtml(title)}</span>
    ${items
      .slice(0, 5)
      .map((item) => `<small>${escapeHtml(item)}</small>`)
      .join("")}
  </div>`;
}

function renderModelProgressDetails(detail = {}) {
  const hasModelDetail = detail.modelInput ||
    detail.modelFocus?.length ||
    detail.modelSearchHints?.length ||
    detail.modelEvidenceTitles?.length ||
    detail.modelToolVisibility;
  if (!hasModelDetail) return "";
  return [
    renderModelInputStats(detail.modelInput),
    detail.modelToolVisibility
      ? `<div class="ai-progress-model-note">${escapeHtml(detail.modelToolVisibility)}</div>`
      : "",
    renderProgressDetailList("模型关注点", detail.modelFocus),
    renderProgressDetailList("可用检索词 / 补证查询", detail.modelSearchHints),
    renderProgressDetailList("证据输入标题", detail.modelEvidenceTitles)
  ].filter(Boolean).join("");
}

function renderProgressTimingBreakdown(detail = {}) {
  const rows = [
    ["搜索", detail.searchMs],
    ["筛选", detail.filterMs],
    ["抓正文", detail.fetchMs]
  ].filter(([, value]) => Number(value) > 0);
  if (!rows.length) return "";
  return `<div class="ai-progress-breakdown">
    ${rows
      .map(([label, value]) => `<span>${escapeHtml(label)} <strong>${escapeHtml(formatAnalysisDuration(value))}</strong></span>`)
      .join("")}
  </div>`;
}

function renderSlowTimingItems(title, items = []) {
  if (!Array.isArray(items) || !items.length) return "";
  return `<div class="ai-progress-slow">
    <span>${escapeHtml(title)}</span>
    ${items
      .slice(0, 3)
      .map((item) => {
        const label = item.label || item.url || "--";
        const suffix = item.count ? ` · 结果 ${item.count}` : item.status && item.status !== "ok" ? ` · ${item.status}` : "";
        return `<small>${escapeHtml(formatAnalysisDuration(item.durationMs))} · ${escapeHtml(label)}${escapeHtml(suffix)}</small>`;
      })
      .join("")}
  </div>`;
}

function renderProgressStepDetails(detail = {}) {
  return [
    renderModelProgressDetails(detail),
    renderProgressTimingBreakdown(detail),
    renderSlowTimingItems("最慢搜索", detail.slowSearches),
    renderSlowTimingItems("最慢正文抓取", detail.slowDocuments)
  ].filter(Boolean).join("");
}

function renderAnalysisProgress(progress = null, { final = false, mode = "validation" } = {}) {
  const steps = Array.isArray(progress?.steps) ? progress.steps : [];
  const current = progress?.currentStep || null;
  const elapsedMs = progress?.elapsedMs || 0;
  const completedCount = steps.filter((step) => step.status === "completed").length;
  const timeline = [
    ...steps,
    ...(current ? [{ ...current, status: "running" }] : [])
  ];
  return `<div class="ai-analysis-progress ${final ? "final" : "running"}">
    <div class="ai-progress-head">
      <div>
        <span>${final ? "本次分析耗时" : "实时分析进度"}</span>
        <strong>${escapeHtml(formatAnalysisDuration(elapsedMs))}</strong>
      </div>
      <p>${escapeHtml(
        final
          ? `完成 ${completedCount} 个步骤`
          : current?.message || (progress ? "正在准备下一步..." : "正在启动分析任务...")
      )}</p>
    </div>
    <div class="ai-progress-timeline">
      ${
        timeline.length
          ? timeline.map((step) => {
              const detail = progressDetailText(step.detail);
              const stepDetails = renderProgressStepDetails(step.detail);
              return `<div class="ai-progress-step ${escapeHtml(step.status || "completed")}">
                <i aria-hidden="true"></i>
                <div>
                  <strong>${escapeHtml(step.message || step.stage || "分析步骤")}</strong>
                  ${detail ? `<small>${escapeHtml(detail)}</small>` : ""}
                  ${stepDetails}
                </div>
                <time>${escapeHtml(formatAnalysisDuration(step.durationMs))}</time>
              </div>`;
            }).join("")
          : `<div class="ai-progress-step running"><i aria-hidden="true"></i><div><strong>创建分析任务</strong><small>等待服务端返回第一步进度</small></div><time>0.0秒</time></div>`
      }
    </div>
    ${!final ? `<p class="ai-progress-note">${mode === "analysis"
      ? "流程：财务数据 → 公司/行业资料 → 财报证据 → 大模型分析。本按钮不会等待七项验证的缺口补证。"
      : "流程：财务数据 → 公司/行业资料 → 财报证据 → 首轮模型 → 按缺口联网补证。服务端优先抓取可审计正文；抓取失败时由 Codex 直接联网兜底补证。"}</p>` : ""}
  </div>`;
}

export function renderFinancialValidationProgressPanel(payload = {}) {
  const panel = $("#financial-validation-progress");
  if (!panel) return;
  if (payload.status === "missing") {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  const progress = payload.analysisProgress || null;
  const final = payload.status === "ok" || payload.status === "error";
  panel.hidden = false;
  panel.innerHTML = `<section class="ai-analysis-card">
    <div class="ai-analysis-header">
      <div>
        <span>AI 七项验证</span>
        <h2>${escapeHtml(
          payload.status === "error"
            ? "验证失败"
            : final
              ? "验证完成"
              : progress?.currentStep?.message || "正在启动七项验证..."
        )}</h2>
      </div>
    </div>
    ${payload.status === "error" ? `<p class="bad">${escapeHtml(payload.message || "调用失败")}</p>` : ""}
    ${renderAnalysisProgress(progress, { final, mode: "validation" })}
  </section>`;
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
    const progress = payload.analysisProgress || null;
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型分析</span>
          <h2>${escapeHtml(progress?.currentStep?.message || "正在分析财务报表...")}</h2>
        </div>
      </div>
      ${renderAnalysisProgress(progress, { mode: payload.analysisMode })}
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
      ${payload.analysisProgress ? renderAnalysisProgress(payload.analysisProgress, { final: true, mode: payload.analysisMode }) : ""}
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
    ${payload.analysisProgress ? renderAnalysisProgress(payload.analysisProgress, { final: true, mode: payload.analysisMode }) : ""}
    ${payload.analysisMode === "analysis" ? "" : renderGapReview(payload)}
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

export function renderFinancialMinesweeperPanel(payload = {}) {
  const panel = $("#financial-minesweeper-panel");
  if (!panel) return;
  if (!payload || payload.status === "missing") {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  if (payload.status === "loading") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>财报排雷</span>
          <h2>正在执行 Minesweeper 结构化预检...</h2>
        </div>
      </div>
      <p class="muted">本次只运行财报排雷，不调用 AI 分析模型。</p>
    </section>`;
    return;
  }
  if (payload.status === "error") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>财报排雷</span>
          <h2>排雷失败</h2>
        </div>
      </div>
      <p class="bad">${escapeHtml(payload.message || "调用失败")}</p>
    </section>`;
    return;
  }
  panel.innerHTML = `<section class="ai-analysis-card">
    <div class="ai-analysis-header">
      <div>
        <span>财报排雷</span>
        <h2>${escapeHtml(payload.symbol || "")} ${escapeHtml(payload.name || "")}</h2>
      </div>
      <div class="ai-analysis-actions">
        <small>${escapeHtml(payload.source || "结构化财务数据预检")} · ${escapeHtml(formatDateTime(payload.generatedAt))} · ${escapeHtml(formatAnalysisDuration(payload.elapsedMs))}</small>
      </div>
    </div>
    ${renderMinesweeper(payload)}
    <p class="ai-disclaimer">本排雷为结构化财务数据预检，PDF 附注、审计报告、客户供应商、问询函等缺口会保留为待核验项。</p>
  </section>`;
}
