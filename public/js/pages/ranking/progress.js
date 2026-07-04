import { $, escapeHtml } from "../../core/dom.js";
import { state } from "../../core/state.js";

export function progressStageLabel(stage) {
  return (
    {
      start: "开始",
      cache: "缓存",
      universe: "股票池",
      calendar: "财报日历",
      "ashare-filings": "A股财报",
      "ashare-forecasts": "业绩预告",
      "ashare-quotes": "A股行情",
      "ashare-score": "A股评分",
      "ashare-notices": "A股公告",
      ticker: "CIK 匹配",
      frames: "SEC 指标",
      score: "评分",
      filings: "财报补全",
      text: "文本解析",
      "next-earnings": "下次财报",
      "price-reaction": "公告后验证",
      diagnostics: "异常整理",
      "focused-analysis": "指定公司",
      fallback: "普通请求",
      error: "错误",
      complete: "完成"
    }[stage] || stage || "进度"
  );
}

export function closeRankingProgressStream() {
  if (!state.rankingEventSource) return;
  state.rankingEventSource.close();
  state.rankingEventSource = null;
}

export function resetRankingProgress(message = "准备开始") {
  state.rankingProgressLog = [];
  const panel = $("#ranking-progress");
  if (!panel) return;
  panel.hidden = false;
  $("#ranking-progress-stage").textContent = "准备";
  $("#ranking-progress-elapsed").textContent = "0.0 秒";
  $("#ranking-progress-message").textContent = message;
  $("#ranking-progress-log").innerHTML = "";
}

export function hideRankingProgress() {
  const panel = $("#ranking-progress");
  if (panel) panel.hidden = true;
}

export function updateRankingProgress(progress) {
  const panel = $("#ranking-progress");
  if (!panel) return;
  panel.hidden = false;
  const label = progressStageLabel(progress.stage);
  const elapsed = Number(progress.elapsedMs || 0) / 1000;
  $("#ranking-progress-stage").textContent = label;
  $("#ranking-progress-elapsed").textContent = `${elapsed.toFixed(1)} 秒`;
  $("#ranking-progress-message").textContent = progress.message || "";
  const entry = `${elapsed.toFixed(1)}s · ${label} · ${progress.message || ""}`;
  if (entry.trim()) {
    const last = state.rankingProgressLog[state.rankingProgressLog.length - 1];
    if (last !== entry) state.rankingProgressLog.push(entry);
    state.rankingProgressLog = state.rankingProgressLog.slice(-8);
    $("#ranking-progress-log").innerHTML = state.rankingProgressLog
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");
  }
}
