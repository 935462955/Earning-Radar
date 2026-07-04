import { state } from "../../core/state.js";

export function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

export function shiftMonth(month, delta) {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthIndex - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

export function timeLabel(value) {
  return (
    {
      "time-pre-market": "盘前",
      "time-after-hours": "盘后",
      "time-during-market": "盘中",
      "time-not-supplied": "待定"
    }[value] || value || "待定"
  );
}

export function formatMarketCap(value, currency = "$") {
  if (!value || value === "N/A") return "--";
  const numeric = marketCapNumber(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return value;
  if (numeric >= 1e12) return `${currency}${(numeric / 1e12).toFixed(2)}T`;
  if (numeric >= 1e9) return `${currency}${(numeric / 1e9).toFixed(1)}B`;
  if (numeric >= 1e6) return `${currency}${(numeric / 1e6).toFixed(1)}M`;
  return `${currency}${numeric.toLocaleString("en-US")}`;
}

export function marketCapNumber(value) {
  if (!value || value === "N/A") return null;
  const numeric = Number(String(value).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(numeric) ? numeric : null;
}

export function isMegaCap(item) {
  return (marketCapNumber(item?.marketCap) || 0) >= 100_000_000_000;
}

export function profileForEvent(item) {
  return state.companyProfiles[item.symbol] || {};
}

export function hasChineseText(value) {
  return /[\u3400-\u9fff]/.test(String(value || ""));
}

export function translationKey(symbol, text) {
  return `${symbol}:${text}`;
}

function stringHash(value) {
  let hash = 0;
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

export function businessExpansionKey(symbol, text) {
  return `${symbol}:${stringHash(text)}`;
}

export function collapsedBusinessText(text, expanded, maxLength = 170) {
  const normalized = String(text || "").replace(/\s+/g, " ").trim();
  if (expanded || normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength).trim()}...`;
}
