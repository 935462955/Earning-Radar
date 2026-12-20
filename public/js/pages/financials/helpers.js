import { escapeHtml } from "../../core/dom.js";
import { pct } from "../../core/format.js";

const FINANCIAL_DISPLAY_YEARS = 10;
const QUARTERS_PER_YEAR = 4;
const LATEST_MARKET_CAP_EXTRA_POINT = 1;

export function financialPageParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    market: params.get("market") === "cn" ? "cn" : "us",
    symbol: params.get("symbol") || "",
    name: params.get("name") || ""
  };
}

export function financialMetricMap(payload) {
  return Object.fromEntries((payload.metrics || []).map((metric) => [metric.key, metric]));
}

export function financialValue(point, key) {
  const value = point?.[key];
  if (value == null || value === "") return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function compactNumber(value, digits = 2) {
  if (!Number.isFinite(value)) return "--";
  return Number(value).toLocaleString("zh-CN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits === 0 || Math.abs(value) >= 100 ? 0 : 1
  });
}

export function formatFinancialValue(value, payload, unit = "money") {
  if (value == null || Number.isNaN(Number(value))) return "--";
  if (unit === "percent") return pct(Number(value));
  if (unit === "ratio") return `${compactNumber(Number(value), 2)}x`;
  if (unit === "count") return `${Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 0 })}户`;
  return `${compactNumber(Number(value) / (payload.unitDivisor || 1), 2)}${payload.unitLabel || ""}`;
}

export function yoyValue(points, index, key) {
  const current = financialValue(points[index], key);
  const currentPoint = points[index] || {};
  const priorIndex =
    currentPoint.quarter != null
      ? points.findIndex((point) => point.year === currentPoint.year - 1 && point.quarter === currentPoint.quarter)
      : index - 1;
  if (priorIndex < 0) return null;
  const prior = financialValue(points[priorIndex], key);
  if (current == null || prior == null || Math.abs(prior) < 1) return null;
  return (current - prior) / Math.abs(prior);
}

function chartColor(index) {
  return ["#2563eb", "#0f9f6e", "#c98500", "#7c3aed", "#ef4444", "#0891b2"][index % 6];
}

export function pointLabel(point) {
  return point.periodLabel || (point.quarter ? `${point.year}Q${point.quarter}` : String(point.year || point.date || ""));
}

function financialDisplayPointLimit(payload) {
  return payload.quarterly?.length
    ? FINANCIAL_DISPLAY_YEARS * QUARTERS_PER_YEAR
    : FINANCIAL_DISPLAY_YEARS;
}

export function financialDisplayPoints(payload) {
  const points = (payload.quarterly?.length ? payload.quarterly : payload.annual || [])
    .filter((point) => point.year)
    .sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return (a.quarter || 0) - (b.quarter || 0);
    });
  return points.slice(-financialDisplayPointLimit(payload));
}

function rawFinancialValue(value, currency) {
  if (value == null || Number.isNaN(Number(value))) return "--";
  return `${currency || ""}${Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
}

function financialTooltipFormatter(payload, metricMap) {
  return (items) => {
    const list = Array.isArray(items) ? items : [items];
    const axis = list[0]?.axisValueLabel || "";
    const rows = list
      .map((item) => {
        const key = item.seriesId || item.seriesName;
        const metric = metricMap[key] || { unit: "money" };
        const value = Array.isArray(item.value) ? item.value[1] : item.value;
        if (value == null || Number.isNaN(Number(value))) return "";
        const rawPrefix = ["count", "percent", "ratio"].includes(metric.unit) ? "" : payload.currency;
        const forecastLower = financialValue(item.data, "forecastLower");
        const forecastUpper = financialValue(item.data, "forecastUpper");
        const forecastRange = forecastLower != null || forecastUpper != null
          ? `<small>预告区间 ${escapeHtml(formatFinancialValue(forecastLower ?? forecastUpper, payload, metric.unit))} 至 ${escapeHtml(formatFinancialValue(forecastUpper ?? forecastLower, payload, metric.unit))}</small>`
          : "";
        return `<div class="tooltip-row">
          <span>${item.marker}${escapeHtml(item.seriesName)}</span>
          <strong>${escapeHtml(formatFinancialValue(value, payload, metric.unit))}</strong>
          <em>${escapeHtml(rawFinancialValue(value, rawPrefix))}</em>
          ${forecastRange}
        </div>`;
      })
      .join("");
    return `<div class="financial-tooltip"><strong>${escapeHtml(axis)}</strong>${rows}</div>`;
  };
}

export function moneyAxisFormatter(payload) {
  return (value) => formatFinancialValue(value, payload, "money");
}

export function percentAxisFormatter(value) {
  return pct(Number(value));
}

export function countAxisFormatter(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  if (Math.abs(number) >= 10000) return `${compactNumber(number / 10000, 2)}万户`;
  return `${compactNumber(number, 0)}户`;
}

export function financialSeries(payload, points, key, options = {}) {
  const metricMap = financialMetricMap(payload);
  const metric = metricMap[key] || { label: key, unit: "money" };
  return {
    id: key,
    name: metric.label,
    type: options.type || "bar",
    yAxisIndex: options.yAxisIndex || 0,
    data: points.map((point) => financialValue(point, key)),
    smooth: options.smooth !== false,
    connectNulls: options.connectNulls === true,
    barMaxWidth: 26,
    symbolSize: 7,
    lineStyle: { width: 3 },
    itemStyle: options.color ? { color: options.color } : undefined,
    emphasis: { focus: "series" }
  };
}

export function financialForecastSeries(payload, points, key, options = {}) {
  const metricMap = financialMetricMap(payload);
  const metric = metricMap[options.metricKey] || { label: options.name || key, unit: "money" };
  return {
    id: key,
    name: options.name || metric.label,
    type: options.type || "bar",
    yAxisIndex: options.yAxisIndex || 0,
    data: points.map((point) => {
      const value = financialValue(point, key);
      if (value == null) return null;
      return {
        value,
        forecastLower: financialValue(point, `${key}Lower`),
        forecastUpper: financialValue(point, `${key}Upper`)
      };
    }),
    barMaxWidth: 26,
    symbolSize: 8,
    lineStyle: { width: 3, type: "dashed" },
    itemStyle: {
      color: options.color,
      opacity: 0.72,
      borderColor: options.borderColor || options.color,
      borderWidth: 2,
      borderType: "dashed"
    },
    emphasis: { focus: "series" }
  };
}

export function baseFinancialChartOption(title, payload, points, yAxes, series) {
  const metricMap = financialMetricMap(payload);
  const defaultVisiblePoints = (points.some((point) => point.quarter) ? FINANCIAL_DISPLAY_YEARS * QUARTERS_PER_YEAR : FINANCIAL_DISPLAY_YEARS) +
    (points.some((point) => point.isLatestMarketCap) ? LATEST_MARKET_CAP_EXTRA_POINT : 0);
  const zoomStart = Math.max(0, 100 - (defaultVisiblePoints / Math.max(points.length, 1)) * 100);
  return {
    color: series.map((item, index) => item.itemStyle?.color || chartColor(index)),
    title: { text: title, left: 0, top: 0, textStyle: { fontSize: 16, fontWeight: 800, color: "#101828" } },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "cross" },
      appendToBody: true,
      formatter: financialTooltipFormatter(payload, metricMap)
    },
    legend: { top: 2, right: 0, type: "scroll" },
    grid: { left: 62, right: yAxes.length > 1 ? 72 : 28, top: 54, bottom: 64, containLabel: true },
    dataZoom: [
      { type: "inside", start: zoomStart, end: 100 },
      { type: "slider", height: 22, bottom: 12, start: zoomStart, end: 100 }
    ],
    xAxis: {
      type: "category",
      data: points.map(pointLabel),
      axisLabel: { rotate: points.length > 10 ? 35 : 0, color: "#344054", fontWeight: 700 }
    },
    yAxis: yAxes,
    series
  };
}

export function chartContainer(title, id, wide = false) {
  return `<section class="chart-card${wide ? " is-wide" : ""}">
    <div class="chart-container" id="${escapeHtml(id)}" role="img" aria-label="${escapeHtml(title)}"></div>
  </section>`;
}

export function marketCapChartPoints(payload, points) {
  const latest = payload.latestMarketCap || {};
  const latestValue = Number(latest.value);
  if (!Number.isFinite(latestValue)) return points;
  const lastPoint = points[points.length - 1] || {};
  const lastMarketDate = lastPoint.marketCapTradeDate || lastPoint.date || "";
  if (latest.tradeDate && lastMarketDate && latest.tradeDate <= lastMarketDate) return points;
  return [
    ...points,
    {
      date: latest.tradeDate || "",
      periodLabel: latest.tradeDate ? `最新市值\n${latest.tradeDate.slice(5)}` : "最新市值",
      marketCap: latestValue,
      revenue: null,
      netIncome: null,
      isLatestMarketCap: true
    }
  ];
}

export function shareholderDisplayPoints(payload) {
  return (payload.shareholderTrend || [])
    .filter((point) => point.date && Number.isFinite(Number(point.shareholderCount)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-40);
}
