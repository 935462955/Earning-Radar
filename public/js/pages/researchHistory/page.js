import { fetchJson } from "../../core/api.js";
import { $, escapeHtml, setStatus } from "../../core/dom.js";
import { formatDateTime } from "../../core/format.js";

function researchJobStatusLabel(status) {
  return {
    planning: "制定计划中",
    awaiting_approval: "等待确认",
    running: "调研中",
    verifying: "验证中",
    ok: "完成",
    disabled: "未启用",
    error: "失败"
  }[status] || status || "--";
}

function verificationLabel(status) {
  return {
    pass: "验证通过",
    needs_more_research: "仍需补证",
    insufficient: "证据不足"
  }[status] || "待验证";
}

function statusClass(status) {
  if (status === "ok") return "good";
  if (status === "error" || status === "disabled") return "bad";
  if (status === "awaiting_approval") return "watch";
  return "muted";
}

function verificationClass(status) {
  if (status === "pass") return "good";
  if (status === "insufficient") return "bad";
  if (status === "needs_more_research") return "watch";
  return "muted";
}

function compactText(value, maxLength = 180) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength).trim()}...`;
}

function tagList(items = []) {
  const tags = items.filter(Boolean).slice(0, 5);
  if (!tags.length) return "";
  return `<div class="research-history-tags">
    ${tags.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
  </div>`;
}

function renderHistoryCard(job) {
  const detailUrl = `/research.html?jobId=${encodeURIComponent(job.id)}`;
  const sourceText =
    job.sourceCount == null
      ? "--"
      : job.usableSourceCount == null
        ? `${job.sourceCount} 个来源`
        : `${job.usableSourceCount}/${job.sourceCount} 个来源可用`;
  const summary = compactText(job.summary || "暂无摘要，打开详情查看任务进度。");
  return `<article class="research-history-card">
    <div class="research-history-main">
      <div>
        <div class="research-history-title-row">
          <h2>${escapeHtml(job.title || "未命名研究任务")}</h2>
          <span class="${statusClass(job.status)}">${escapeHtml(researchJobStatusLabel(job.status))}</span>
        </div>
        <p>${escapeHtml(summary)}</p>
      </div>
      <div class="research-history-actions">
        ${job.canRetry ? `<button class="secondary-button research-history-retry" data-job-id="${escapeHtml(job.id)}" type="button">按原计划重试</button>` : ""}
        <a class="secondary-button" href="${escapeHtml(detailUrl)}">查看详情</a>
      </div>
    </div>
    <div class="research-history-meta">
      <span>创建 ${escapeHtml(formatDateTime(job.createdAt))}</span>
      <span>更新 ${escapeHtml(formatDateTime(job.updatedAt || job.generatedAt))}</span>
      <span>${escapeHtml(job.autoDiscover ? "自动发现" : "手动资料")}</span>
      ${job.lookbackDays ? `<span>范围 ${escapeHtml(job.lookbackDays)} 天</span>` : ""}
      <span>${escapeHtml(sourceText)}</span>
      <span>${escapeHtml(job.hotIndustryCount || 0)} 个行业</span>
      <span>${escapeHtml(job.targetCount || 0)} 个标的</span>
      <span class="${verificationClass(job.verificationStatus)}">${escapeHtml(verificationLabel(job.verificationStatus))}</span>
    </div>
    ${tagList(job.hotIndustries)}
    ${tagList(job.targets)}
  </article>`;
}

function renderHistory(payload) {
  const list = $("#research-history-list");
  const subtitle = $("#research-history-subtitle");
  if (subtitle) {
    subtitle.textContent = `${payload.total || 0} 个历史任务 | 更新 ${formatDateTime(payload.generatedAt)}`;
  }
  if (!list) return;
  if (!payload.jobs?.length) {
    list.innerHTML = '<div class="empty-cell">暂无历史研究任务。完成一次多源调研后会自动出现在这里。</div>';
    return;
  }
  list.innerHTML = payload.jobs.map(renderHistoryCard).join("");
  list.querySelectorAll(".research-history-retry").forEach((button) => {
    button.addEventListener("click", () => retryResearchJob(button.dataset.jobId));
  });
}

async function retryResearchJob(jobId) {
  if (!jobId) return;
  setStatus("#research-history-status", "正在沿用已确认计划重试任务...");
  const buttons = document.querySelectorAll(".research-history-retry");
  buttons.forEach((button) => {
    button.disabled = true;
    button.classList.add("loading");
  });
  try {
    const job = await fetchJson(`/api/research/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: "POST"
    });
    setStatus("#research-history-status", "已开始重试，正在打开任务详情...", "ok");
    window.location.href = `/research.html?jobId=${encodeURIComponent(job.id)}`;
  } catch (error) {
    setStatus("#research-history-status", `重试失败：${error.message}`, "error");
    buttons.forEach((button) => {
      button.disabled = false;
      button.classList.remove("loading");
    });
  }
}

async function loadResearchHistory() {
  const button = $("#refresh-research-history");
  if (button) {
    button.disabled = true;
    button.classList.add("loading");
  }
  setStatus("#research-history-status", "正在读取历史研究任务...");
  try {
    const payload = await fetchJson("/api/research/jobs?limit=200");
    renderHistory(payload);
    setStatus("#research-history-status", `完成：读取 ${payload.jobs?.length || 0}/${payload.total || 0} 个任务。`, "ok");
  } catch (error) {
    setStatus("#research-history-status", `读取失败：${error.message}`, "error");
    $("#research-history-list").innerHTML = '<div class="empty-cell">历史任务读取失败。</div>';
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove("loading");
    }
  }
}

export function initResearchHistory() {
  $("#refresh-research-history")?.addEventListener("click", loadResearchHistory);
  loadResearchHistory();
}
