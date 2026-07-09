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

const TARGET_CRITERIA = [
  ["industryHeat", "行业景气"],
  ["earningsGrowth", "业绩高增"],
  ["growthDurability", "持续增长"],
  ["valuation", "价值低估"],
  ["supplyDemand", "供不应求"]
];

const LEADER_CRITERIA = [
  ["earningsAcceleration", "业绩高增速"],
  ["newProductMarket", "新产品/新市场"],
  ["marketCeiling", "赛道天花板"],
  ["supplyDemandBottleneck", "供需瓶颈"],
  ["calculatorValidation", "计算器测算"],
  ["managementValidation", "管理层验证"],
  ["institutionalValidation", "机构/筹码"]
];

function researchScoreClass(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "muted";
  if (number >= 75) return "good";
  if (number >= 50) return "watch";
  return "bad";
}

function renderTargetCriteria(item = {}) {
  const scores = item.criteriaScores || {};
  if (!scores || !Object.keys(scores).length) return "";
  return `<div class="target-criteria-grid">
    ${TARGET_CRITERIA.map(([key, label]) => {
      const value = scores[key];
      return `<div class="target-criterion ${researchScoreClass(value)}">
        <span>${label}</span>
        <strong>${researchScore(value)}</strong>
      </div>`;
    }).join("")}
  </div>`;
}

function renderTargetViews(item = {}) {
  const rows = [
    ["增长", item.growthView],
    ["估值", item.valuationView],
    ["供需", item.supplyDemandView]
  ].filter(([, value]) => value);
  if (!rows.length) return "";
  return `<div class="target-view-list">
    ${rows.map(([label, value]) => `<p><strong>${label}</strong>${escapeHtml(value)}</p>`).join("")}
  </div>`;
}

function renderTargetCriterionEvidence(item = {}) {
  const evidence = item.criteriaEvidence || {};
  if (!evidence || !Object.keys(evidence).length) return "";
  return `<div class="target-evidence-grid">
    ${TARGET_CRITERIA.map(([key, label]) => {
      const items = Array.isArray(evidence[key]) ? evidence[key].slice(0, 3) : [];
      return `<div>
        <strong>${label}</strong>
        ${researchList(items)}
      </div>`;
    }).join("")}
  </div>`;
}

function leaderStatusClass(item = {}) {
  const status = item.status || "";
  if (/不通过|红线|高风险/.test(status)) return "bad";
  if (/缺证据|待验证/.test(status)) return "muted";
  if (/部分|中性/.test(status)) return "watch";
  return researchScoreClass(item.score);
}

function renderLeaderValidation(validation = null) {
  if (!validation || !Array.isArray(validation.checks)) return "";
  const checksByKey = Object.fromEntries(validation.checks.map((item) => [item.key, item]));
  return `<div class="leader-validation-mini">
    <div class="leader-mini-head">
      <div>
        <strong>龙头潜力七项验证</strong>
        <span>${escapeHtml(validation.level || "待验证")} · ${researchScore(validation.score)}分</span>
      </div>
    </div>
    <p>${escapeHtml(validation.summary || "")}</p>
    <div class="leader-mini-grid">
      ${LEADER_CRITERIA.map(([key, label]) => {
        const item = checksByKey[key] || validation.checks.find((entry) => entry.label === label) || {};
        return `<details class="leader-mini-check ${leaderStatusClass(item)}">
          <summary>
            <span>${escapeHtml(item.label || label)}</span>
            <strong>${researchScore(item.score)}</strong>
          </summary>
          <div>
            ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ""}
            <h4>证据</h4>
            ${researchList(item.evidence)}
            <h4>缺口</h4>
            ${researchList(item.missingEvidence)}
            ${
              Array.isArray(item.risks) && item.risks.length
                ? `<h4>风险</h4>${researchList(item.risks)}`
                : ""
            }
          </div>
        </details>`;
      }).join("")}
    </div>
    ${
      Array.isArray(validation.redFlags) && validation.redFlags.length
        ? `<div class="leader-mini-redflags"><strong>排雷红线</strong>${researchList(validation.redFlags)}</div>`
        : ""
    }
  </div>`;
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
  const extraRows = [
    ["渗透率/阶段", item.penetrationView],
    ["拐点信号", Array.isArray(item.inflectionSignals) ? item.inflectionSignals.join(" / ") : ""],
    ["瓶颈环节", Array.isArray(item.bottleneckSegments) ? item.bottleneckSegments.join(" / ") : ""],
    ["排除红线", Array.isArray(item.exclusionRedFlags) ? item.exclusionRedFlags.join(" / ") : ""]
  ].filter(([, value]) => value);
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
    ${
      extraRows.length
        ? `<div class="target-view-list">${extraRows
            .map(([label, value]) => `<p><strong>${escapeHtml(label)}</strong>${escapeHtml(value)}</p>`)
            .join("")}</div>`
        : ""
    }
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
    <div class="research-meta-row">
      ${item.recommendationLevel ? `<span>${escapeHtml(item.recommendationLevel)}</span>` : ""}
      ${item.evidenceLevel ? `<span>${escapeHtml(item.evidenceLevel)}</span>` : ""}
    </div>
    <p class="research-logic">${escapeHtml(item.logic || "")}</p>
    ${renderTargetCriteria(item)}
    ${renderTargetViews(item)}
    ${renderLeaderValidation(item.leaderValidation)}
    <div class="research-card-body">
      ${renderTargetCriterionEvidence(item)}
      ${
        Array.isArray(item.missingEvidence) && item.missingEvidence.length
          ? `<h4>证据缺口</h4>${researchList(item.missingEvidence)}`
          : ""
      }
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

function researchJobStatusLabel(status) {
  return {
    planning: "正在制定调研计划",
    awaiting_approval: "等待确认计划",
    running: "正在执行调研",
    verifying: "正在验证结果",
    ok: "完成",
    disabled: "未启用",
    error: "失败"
  }[status] || status || "--";
}

function researchVerificationStatusText(status) {
  return {
    pass: "验证通过",
    needs_more_research: "仍需补充资料",
    insufficient: "证据不足"
  }[status] || status || "待验证";
}

function researchVerificationRoundLimit(payload = {}) {
  const raw =
    payload.verificationRoundLimit ??
    payload.verificationMaxRounds ??
    payload.input?.verificationMaxRounds ??
    $("#research-verification-rounds")?.value;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) return 5;
  return Math.max(0, Math.min(20, value));
}

function researchVerificationStopReasonText(reason = "") {
  return {
    pass: "验证通过",
    no_missing_queries: "没有新的可执行补搜查询",
    round_limit: "达到循环上限",
    forced_gap: "系统强制质检发现缺口",
    needs_more_research: "仍需补充资料",
    insufficient: "证据不足"
  }[reason] || reason || "";
}

function renderResearchLoopSummary(payload = {}) {
  const rounds = Array.isArray(payload.supplementRounds) ? payload.supplementRounds.length : 0;
  const limit = researchVerificationRoundLimit(payload);
  const stopReason = researchVerificationStopReasonText(payload.verificationStopReason);
  return `<p class="ai-data-quality">Agent 循环：已补搜验证 ${rounds}/${limit} 轮${
    stopReason ? `，停止原因：${escapeHtml(stopReason)}` : ""
  }。</p>`;
}

function renderResearchProgress(events = []) {
  if (!Array.isArray(events) || !events.length) return "";
  return `<div class="research-agent-progress">
    <h3>任务进度</h3>
    <ol>
      ${events
        .slice(-12)
        .map((event) => {
          const time = event.at ? formatDateTime(event.at) : "";
          return `<li><span>${escapeHtml(time)}</span>${escapeHtml(event.message || "")}</li>`;
        })
        .join("")}
    </ol>
  </div>`;
}

function renderResearchPlan(plan = {}) {
  const topics = Array.isArray(plan.searchTopics) ? plan.searchTopics : [];
  return `<section class="research-agent-plan">
    <div class="ai-evidence-title">
      <h3>调研计划</h3>
      <span>${topics.length} 个主题</span>
    </div>
    <p class="ai-summary">${escapeHtml(plan.summary || "等待生成调研计划。")}</p>
    ${plan.researchGoal ? `<p class="research-logic">${escapeHtml(plan.researchGoal)}</p>` : ""}
    <div class="research-plan-grid">
      ${topics
        .map(
          (topic) => `<article>
            <div class="research-card-header">
              <div>
                <h4>${escapeHtml(topic.name || "未命名主题")}</h4>
                <p>${escapeHtml(topic.priority || "常规优先级")}</p>
              </div>
            </div>
            <p>${escapeHtml(topic.rationale || "")}</p>
            <strong>搜索词</strong>
            ${researchList(topic.queries)}
            <strong>预期证据</strong>
            ${researchList(topic.expectedEvidence)}
          </article>`
        )
        .join("") || '<div class="empty-cell">暂无计划主题。</div>'}
    </div>
    <div class="ai-analysis-grid">
      ${renderAiSection("来源策略", plan.sourcePlan)}
      ${renderAiSection("验证清单", plan.validationChecklist)}
      ${renderAiSection("计划风险", plan.risks)}
    </div>
  </section>`;
}

function renderResearchVerification(verification = null) {
  if (!verification) return "";
  const statusClass =
    verification.status === "pass" ? "good" : verification.status === "insufficient" ? "bad" : "muted";
  return `<section class="research-verification">
    <div class="ai-evidence-title">
      <h3>验证结论</h3>
      <span class="${statusClass}">${escapeHtml(researchVerificationStatusText(verification.status))}</span>
    </div>
    <p class="ai-summary">${escapeHtml(verification.summary || "")}</p>
    <div class="research-plan-grid">
      ${(verification.coverage || [])
        .map(
          (item) => `<article>
            <h4>${escapeHtml(item.direction || "覆盖项")}</h4>
            <p>${escapeHtml(item.status || "")}</p>
            <strong>证据</strong>
            ${researchList(item.evidence)}
            <strong>缺口</strong>
            ${researchList(item.gaps)}
          </article>`
        )
        .join("")}
    </div>
    <div class="ai-analysis-grid">
      ${renderAiSection("证据质量", verification.evidenceQuality)}
      ${renderAiSection("问题", verification.issues)}
      ${renderAiSection("需补充搜索", verification.missingQueries)}
    </div>
    ${verification.recommendation ? `<p class="ai-data-quality">${escapeHtml(verification.recommendation)}</p>` : ""}
  </section>`;
}

function attachResearchJobActions(job) {
  $("#approve-research-plan")?.addEventListener("click", () => approveResearchPlan(job.id));
  $("#revise-research-plan")?.addEventListener("click", () => reviseResearchPlan(job.id));
}

function renderResearchJob(job) {
  const panel = $("#research-result");
  if (!panel) return;
  if (job.status === "ok" && job.result) {
    renderResearchResult({
      ...job.result,
      plan: job.plan || job.result.plan,
      verification: job.verification || job.result.verification,
      events: job.events || [],
      jobId: job.id,
      cache: job.cache === "latest" ? "latest" : job.result.cache
    });
    return;
  }
  if ((job.status === "disabled" || job.status === "error") && job.result) {
    renderResearchResult({ ...job.result, events: job.events || [], jobId: job.id });
    return;
  }
  const canApprove = job.status === "awaiting_approval";
  const isBusy = ["planning", "running", "verifying"].includes(job.status);
  panel.innerHTML = `<section class="ai-analysis-card research-result-card">
    <div class="ai-analysis-header">
      <div>
        <span>Agent 调研任务</span>
        <h2>${escapeHtml(researchJobStatusLabel(job.status))}</h2>
      </div>
      <div class="ai-analysis-actions">
        <small>${escapeHtml(job.provider || "AI")} · ${escapeHtml(job.model || "")} · ${escapeHtml(job.id || "")}</small>
      </div>
    </div>
    ${job.message ? `<p class="${job.status === "error" ? "bad" : "muted"}">${escapeHtml(job.message)}</p>` : ""}
    ${renderResearchProgress(job.events || [])}
    ${job.plan ? renderResearchPlan(job.plan) : '<div class="empty-cell">正在生成计划...</div>'}
    ${
      canApprove
        ? `<div class="research-agent-approval">
            <p>${escapeHtml(job.plan?.userConfirmationQuestion || "请确认是否按以上计划执行调研。")}</p>
            <div class="research-agent-actions">
              <button class="primary-button" id="approve-research-plan" type="button">确认计划并开始</button>
              <button class="secondary-button" id="revise-research-plan" type="button">按反馈重做计划</button>
            </div>
            <textarea id="research-plan-feedback" rows="3" placeholder="可选：例如增加某个行业、排除某类来源、优先看公告/财报/IR、券商数据或行业数据"></textarea>
          </div>`
        : ""
    }
    ${isBusy ? '<p class="muted">页面会自动刷新任务进度。</p>' : ""}
  </section>`;
  attachResearchJobActions(job);
}

function renderResearchResult(payload) {
  const panel = $("#research-result");
  if (!panel) return;
  if (payload.status === "loading") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型调研汇总</span>
          <h2>${payload.autoDiscover ? "正在自动搜索高影响力资料..." : "正在抓取资料并分析..."}</h2>
        </div>
      </div>
      <p class="muted">${
        payload.autoDiscover
          ? "系统会先按来源权威、近期性、专业/数据特征和搜索排序筛选资料，再抓取靠前来源正文或 PDF。"
          : "会优先使用链接正文；抓不到正文的来源会保留为失败项或搜索摘要线索。"
      }</p>
    </section>`;
    return;
  }
  if (payload.status === "error") {
    panel.innerHTML = `<section class="ai-analysis-card">
      <div class="ai-analysis-header">
        <div>
          <span>大模型调研汇总</span>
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
          <span>大模型调研汇总</span>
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
  const cacheLabel = payload.cache === "hit" ? "缓存" : payload.cache === "latest" ? "上次结果" : "新分析";
  const title = payload.focus || (payload.autoDiscover ? "自动发现资料" : "综合资料");
  panel.innerHTML = `<section class="ai-analysis-card research-result-card">
    <div class="ai-analysis-header">
      <div>
        <span>大模型调研汇总</span>
        <h2>${escapeHtml(title)}</h2>
      </div>
      <div class="ai-analysis-actions">
        <small>${providerLabel} · ${escapeHtml(payload.model || "")} · ${cacheLabel} · ${escapeHtml(formatDateTime(payload.generatedAt))}</small>
        <button class="secondary-button" id="rerun-research" type="button">重新分析</button>
      </div>
    </div>
    <p class="ai-summary">${escapeHtml(analysis.summary || "")}</p>
    ${payload.discoveryNote ? `<p class="ai-data-quality">${escapeHtml(payload.discoveryNote)}</p>` : ""}
    ${renderResearchLoopSummary(payload)}
    ${renderResearchProgress(payload.events || [])}
    ${payload.plan ? renderResearchPlan(payload.plan) : ""}
    ${renderResearchVerification(payload.verification)}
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
      <h2>推荐候选标的</h2>
      <span>${(analysis.targets || []).length} 个</span>
    </div>
    <p class="research-section-note">按五项评分做快速筛选，并按业绩、新品/新市场、天花板、供需瓶颈、计算器测算、管理层、机构/筹码七项验证；仅作研究候选，不构成买卖建议。</p>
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
    lookbackDays: $("#research-lookback-days")?.value || "14",
    verificationMaxRounds: $("#research-verification-rounds")?.value || "5",
    autoDiscover
  };
}

let researchPollTimer = null;
let researchHasUserAction = false;

function setResearchButtonsBusy(isBusy, force = false) {
  const button = $("#analyze-research");
  const discoverButton = $("#discover-research");
  const refreshButton = $("#refresh-research");
  [button, discoverButton, refreshButton].forEach((item) => {
    if (!item) return;
    item.disabled = isBusy;
    item.classList.toggle("loading", isBusy);
  });
  if (button) button.textContent = isBusy ? (force ? "重新分析中" : "分析中") : "AI 汇总";
  if (discoverButton) discoverButton.textContent = isBusy ? (force ? "重新搜索中" : "搜索中") : "自动调研";
}

function stopResearchPolling() {
  if (researchPollTimer) {
    clearInterval(researchPollTimer);
    researchPollTimer = null;
  }
}

function researchJobIsActive(job) {
  return ["planning", "running", "verifying"].includes(job?.status);
}

function researchJobIdFromUrl() {
  return new URLSearchParams(window.location.search).get("jobId") || "";
}

function updateResearchStatusFromJob(job) {
  if (!job) return;
  if (job.status === "awaiting_approval") {
    setStatus("#research-status", "计划已生成，请确认后开始执行调研。", "");
    return;
  }
  if (job.status === "ok") {
    const result = job.result || {};
    const verificationStatus = job.verification?.status || result.verification?.status;
    const supplementRoundCount = Array.isArray(result.supplementRounds) ? result.supplementRounds.length : 0;
    const roundLimit = researchVerificationRoundLimit(result);
    const prefix = verificationStatus === "pass" ? "完成" : "已返回待验证结果";
    const roundText = `，补搜验证 ${supplementRoundCount}/${roundLimit} 轮`;
    setStatus(
      "#research-status",
      `${prefix}：${result.usableSourceCount || 0}/${result.sourceCount || 0} 个来源可用，${researchVerificationStatusText(verificationStatus)}${roundText}。`,
      verificationStatus === "pass" ? "ok" : ""
    );
    return;
  }
  if (job.status === "error") {
    setStatus("#research-status", `任务失败：${job.message || "未知错误"}`, "error");
    return;
  }
  if (job.status === "disabled") {
    setStatus("#research-status", job.message || "AI 未启用。");
    return;
  }
  setStatus("#research-status", `${researchJobStatusLabel(job.status)}...`);
}

async function refreshResearchJob(id) {
  const job = await fetchJson(`/api/research/jobs/${encodeURIComponent(id)}`);
  state.researchJob = job;
  renderResearchJob(job);
  updateResearchStatusFromJob(job);
  setResearchButtonsBusy(researchJobIsActive(job));
  if (!researchJobIsActive(job)) stopResearchPolling();
  return job;
}

function watchResearchJob(id) {
  stopResearchPolling();
  researchPollTimer = setInterval(() => {
    refreshResearchJob(id).catch((error) => {
      stopResearchPolling();
      renderResearchResult({ status: "error", message: error.message });
      setStatus("#research-status", `刷新任务失败：${error.message}`, "error");
      setResearchButtonsBusy(false);
    });
  }, 2000);
}

async function approveResearchPlan(jobId) {
  researchHasUserAction = true;
  setResearchButtonsBusy(true);
  setStatus("#research-status", "已确认计划，开始搜索和抓取资料...");
  try {
    const job = await fetchJson(`/api/research/jobs/${encodeURIComponent(jobId)}/approve`, {
      method: "POST"
    });
    state.researchJob = job;
    renderResearchJob(job);
    updateResearchStatusFromJob(job);
    if (researchJobIsActive(job)) watchResearchJob(job.id);
  } catch (error) {
    renderResearchResult({ status: "error", message: error.message });
    setStatus("#research-status", `启动任务失败：${error.message}`, "error");
    setResearchButtonsBusy(false);
  }
}

async function reviseResearchPlan(jobId) {
  researchHasUserAction = true;
  const feedback = $("#research-plan-feedback")?.value || "";
  setResearchButtonsBusy(true);
  setStatus("#research-status", "正在按反馈重做调研计划...");
  try {
    const job = await fetchJson(`/api/research/jobs/${encodeURIComponent(jobId)}/revise`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedback })
    });
    state.researchJob = job;
    renderResearchJob(job);
    updateResearchStatusFromJob(job);
    if (researchJobIsActive(job)) watchResearchJob(job.id);
  } catch (error) {
    renderResearchResult({ status: "error", message: error.message });
    setStatus("#research-status", `重做计划失败：${error.message}`, "error");
    setResearchButtonsBusy(false);
  }
}

async function loadResearchAnalysis(force = false, options = {}) {
  researchHasUserAction = true;
  let autoDiscover = options.autoDiscover === true;
  let payload = researchInputPayload(autoDiscover);
  if (!payload.urls.trim() && !payload.text.trim() && !payload.focus.trim()) {
    autoDiscover = true;
    payload = researchInputPayload(true);
  }
  stopResearchPolling();
  setResearchButtonsBusy(true, force);
  setStatus(
    "#research-status",
    autoDiscover
      ? force
        ? `正在强制刷新最近 ${payload.lookbackDays || 14} 天市场脉冲、抓取多源资料并调用大模型，最多补搜验证 ${payload.verificationMaxRounds || 5} 轮...`
        : `正在自动搜索最近 ${payload.lookbackDays || 14} 天市场脉冲、抓取正文并调用大模型，最多补搜验证 ${payload.verificationMaxRounds || 5} 轮...`
      : force
        ? `正在刷新资料并调用大模型，最多补搜验证 ${payload.verificationMaxRounds || 5} 轮...`
        : `正在读取资料并调用大模型，最多补搜验证 ${payload.verificationMaxRounds || 5} 轮...`
  );
  renderResearchResult({ status: "loading", autoDiscover });
  try {
    const job = await fetchJson(`/api/research/jobs${force ? "?force=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    state.researchJob = job;
    renderResearchJob(job);
    updateResearchStatusFromJob(job);
    if (researchJobIsActive(job)) watchResearchJob(job.id);
  } catch (error) {
    renderResearchResult({ status: "error", message: error.message });
    setStatus("#research-status", `分析失败：${error.message}`, "error");
    setResearchButtonsBusy(false);
  }
}

async function loadLatestResearchJob() {
  try {
    const job = await fetchJson("/api/research/jobs/latest");
    if (researchHasUserAction) return;
    state.researchJob = job;
    renderResearchJob(job);
    updateResearchStatusFromJob(job);
    const active = researchJobIsActive(job);
    setResearchButtonsBusy(active);
    if (active) watchResearchJob(job.id);
  } catch (error) {
    if (/not found/i.test(error.message || "")) return;
    setStatus("#research-status", `读取上次调研结果失败：${error.message}`, "error");
  }
}

export function initResearch() {
  $("#analyze-research")?.addEventListener("click", () => loadResearchAnalysis(false));
  $("#discover-research")?.addEventListener("click", () => loadResearchAnalysis(false, { autoDiscover: true }));
  $("#refresh-research")?.addEventListener("click", () => loadResearchAnalysis(true, { autoDiscover: true }));
  const jobId = researchJobIdFromUrl();
  if (jobId) {
    researchHasUserAction = true;
    setStatus("#research-status", "正在读取历史研究任务...");
    refreshResearchJob(jobId)
      .then((job) => {
        if (researchJobIsActive(job)) watchResearchJob(job.id);
      })
      .catch((error) => {
        renderResearchResult({ status: "error", message: error.message });
        setStatus("#research-status", `读取历史任务失败：${error.message}`, "error");
      });
    return;
  }
  loadLatestResearchJob();
}
