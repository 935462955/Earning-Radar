import { escapeHtml } from "../../core/dom.js";
import { pct, signedPct } from "../../core/format.js";

export function metricGrowthCell(metric) {
  if (!metric) return "--";
  if (metric.turnaround) return '<span class="good">扭亏</span>';
  const value = metric.growthPct;
  if (value == null) return "--";
  const cls = value >= 0.25 ? "good" : value < 0 ? "bad" : "";
  return `<span class="${cls}">${pct(value)}</span>`;
}

export function metricQoqLine(metric) {
  if (!metric) return '<div class="muted">环比 --</div>';
  if (metric.qoqTurnaround) return '<div class="muted">环比 <span class="good">扭亏</span></div>';
  const value = metric.qoqPct;
  if (value == null) return '<div class="muted">环比 --</div>';
  const cls = value >= 0.1 ? "good" : value < 0 ? "bad" : "";
  const title = metric.qoqSource ? ` title="${escapeHtml(metric.qoqSource)}"` : "";
  return `<div class="muted"${title}>环比 <span class="${cls}">${pct(value)}</span></div>`;
}

function signalChips(signals) {
  if (!signals?.length) return '<span class="muted">--</span>';
  return signals
    .slice(0, 4)
    .map((signal) => {
      const hit = signal.hits?.[0];
      const title = hit ? `${hit.form} ${hit.filingDate}: ${hit.context}` : signal.label;
      return `<a class="signal-chip" title="${escapeHtml(title)}" href="${escapeHtml(
        hit?.url || "#"
      )}" target="_blank" rel="noreferrer">${escapeHtml(signal.label)}</a>`;
    })
    .join("");
}

function customFindingChips(findings) {
  if (!findings?.length) return "";
  return findings
    .map(
      (finding) =>
        `<span class="custom-chip" title="${escapeHtml(finding.value || "")}">${escapeHtml(
          finding.label
        )}</span>`
    )
    .join("");
}

export function rowSignalChips(row) {
  const custom = customFindingChips(row.customFindings);
  const defaultSignals = signalChips(row.signals);
  if (custom && defaultSignals.includes("muted")) return custom;
  return `${custom}${defaultSignals}`;
}

export function nextEarningsCell(nextEarnings) {
  if (!nextEarnings?.date) {
    const note = nextEarnings?.note || "暂未找到下一次财报日期";
    const label = nextEarnings?.label || "";
    return `<div class="next-earnings-cell missing" title="${escapeHtml(note)}">
      <span>未公布</span>
      ${label ? `<small>${escapeHtml(label)}</small>` : ""}
    </div>`;
  }
  const details = [
    nextEarnings.label || "",
    nextEarnings.time || "",
    nextEarnings.epsForecast ? `EPS ${nextEarnings.epsForecast}` : ""
  ]
    .filter(Boolean)
    .join(" · ");
  const titleParts = [
    nextEarnings.source || "",
    nextEarnings.firstAppointmentDate ? `首次预约 ${nextEarnings.firstAppointmentDate}` : "",
    nextEarnings.actualPublishDate ? `实际披露 ${nextEarnings.actualPublishDate}` : ""
  ].filter(Boolean);
  return `<div class="next-earnings-cell" title="${escapeHtml(titleParts.join("；"))}">
    <strong>${escapeHtml(nextEarnings.date)}</strong>
    <small>${escapeHtml(details || nextEarnings.reportDate || "")}</small>
  </div>`;
}

function reactionTone(reaction) {
  if (!reaction || reaction.status === "missing" || reaction.status === "error") return "missing";
  if (reaction.status === "pending") return "pending";
  const pctValue = reaction.post20?.pct ?? reaction.post5?.pct ?? reaction.postLatest?.pct;
  if (pctValue == null) return "pending";
  if (pctValue <= -0.05) return "bad";
  if (pctValue >= 0.05) return "good";
  return "neutral";
}

export function announcementReactionCell(reaction) {
  if (!reaction) return '<span class="muted">--</span>';
  const postLabel = reaction.post20
    ? `T+20 ${signedPct(reaction.post20.pct)}`
    : reaction.post5
      ? `T+5 ${signedPct(reaction.post5.pct)}`
      : reaction.postLatest
        ? `最新 ${signedPct(reaction.postLatest.pct)}`
        : "等待交易";
  const title = [
    reaction.source || "",
    reaction.baseTiming ? `${reaction.baseTiming} ${reaction.baseDate || ""}` : "",
    reaction.pre20 ? `前20交易日 ${signedPct(reaction.pre20.pct)} (${reaction.pre20.fromDate}→${reaction.pre20.toDate})` : "",
    reaction.post5 ? `T+5 ${signedPct(reaction.post5.pct)} (${reaction.post5.fromDate}→${reaction.post5.toDate})` : "",
    reaction.post20 ? `T+20 ${signedPct(reaction.post20.pct)} (${reaction.post20.fromDate}→${reaction.post20.toDate})` : "",
    reaction.note || ""
  ]
    .filter(Boolean)
    .join("；");
  return `<div class="reaction-cell ${reactionTone(reaction)}" title="${escapeHtml(title)}">
    <strong>${escapeHtml(reaction.conclusion || "--")}</strong>
    <small>前20 ${signedPct(reaction.pre20?.pct)} / ${escapeHtml(postLabel)}</small>
    <small>${escapeHtml(reaction.baseDate ? `基准 ${reaction.baseDate}` : reaction.eventDate || "")}</small>
  </div>`;
}

function previewTone(preview) {
  if (!preview || preview.status !== "ok") return "missing";
  if (preview.tone) return preview.tone;
  if ((preview.confirmScore || 0) - (preview.riskScore || 0) >= 20) return "good";
  if ((preview.riskScore || 0) - (preview.confirmScore || 0) >= 20) return "bad";
  return "neutral";
}

export function announcementPreviewCell(preview) {
  if (!preview) return '<span class="muted">--</span>';
  const title = [
    preview.source || "",
    preview.note || "",
    preview.pre20 ? `前20交易日 ${signedPct(preview.pre20.pct)} (${preview.pre20.fromDate}→${preview.pre20.toDate})` : "",
    preview.pre60 ? `前60交易日 ${signedPct(preview.pre60.pct)} (${preview.pre60.fromDate}→${preview.pre60.toDate})` : "",
    preview.confirmReasons?.length ? `确认因素：${preview.confirmReasons.join("；")}` : "",
    preview.riskReasons?.length ? `兑现风险：${preview.riskReasons.join("；")}` : ""
  ]
    .filter(Boolean)
    .join("；");
  const reasonText = preview.reasons?.length ? preview.reasons.slice(0, 2).join(" / ") : preview.note || "";
  return `<div class="reaction-cell preview-cell ${previewTone(preview)}" title="${escapeHtml(title)}">
    <strong>${escapeHtml(preview.conclusion || "--")}</strong>
    <small>确认 ${escapeHtml(preview.confirmScore ?? "--")} / 风险 ${escapeHtml(preview.riskScore ?? "--")}</small>
    <small>${escapeHtml(reasonText)}</small>
  </div>`;
}
