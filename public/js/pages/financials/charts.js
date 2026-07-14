import { $ } from "../../core/dom.js";
import { state } from "../../core/state.js";
import {
  baseFinancialChartOption,
  chartContainer,
  countAxisFormatter,
  financialSeries,
  financialForecastSeries,
  marketCapChartPoints,
  moneyAxisFormatter,
  percentAxisFormatter,
  shareholderDisplayPoints
} from "./helpers.js";

export function disposeFinancialCharts() {
  state.financialCharts.forEach((chart) => chart.dispose());
  state.financialCharts = [];
}

export function renderFinancialCharts(payload, points) {
  disposeFinancialCharts();
  const forecastPoints = (payload.forecastPoints || [])
    .filter((point) => point?.year)
    .sort((a, b) => a.year - b.year || (a.quarter || 0) - (b.quarter || 0));
  const incomePoints = [...points, ...forecastPoints]
    .sort((a, b) => a.year - b.year || (a.quarter || 0) - (b.quarter || 0));
  const marketPoints = marketCapChartPoints(payload, incomePoints);
  const shareholderPoints = shareholderDisplayPoints(payload);
  const quarterCaption = payload.market === "us" ? "公司财年季度" : "季度";
  const quarterEndCaption = payload.market === "us" ? "公司财年季度末" : "季度末";
  const chartDefs = [
    {
      id: "financial-chart-market-cap",
      title: `市值与营收/净利润（${quarterCaption} + 业绩预告 + 最新市值）`,
      wide: true,
      points: marketPoints,
      yAxes: [
        { type: "value", name: `财报/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `市值/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, marketPoints, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, marketPoints, "netIncome", { type: "bar", color: "#10b981" }),
        financialForecastSeries(payload, marketPoints, "forecastRevenue", { name: "预告营收", metricKey: "revenue", type: "bar", color: "#60a5fa" }),
        financialForecastSeries(payload, marketPoints, "forecastNetIncome", { name: "预告归母净利润", metricKey: "netIncome", type: "bar", color: "#34d399" }),
        financialSeries(payload, marketPoints, "marketCap", { type: "line", yAxisIndex: 1, color: "#111827" })
      ]
    },
    ...(shareholderPoints.length
      ? [
          {
            id: "financial-chart-shareholders",
            title: "股东人数趋势",
            points: shareholderPoints,
            yAxes: [
              {
                type: "value",
                name: "户数",
                axisLabel: { formatter: countAxisFormatter },
                splitLine: { lineStyle: { color: "#edf1f7" } }
              }
            ],
            series: [
              financialSeries(payload, shareholderPoints, "shareholderCount", {
                type: "line",
                color: "#dc2626"
              })
            ]
          }
        ]
      : []),
    {
      id: "financial-chart-income",
      title: `营收与利润（${quarterCaption}，含业绩预告）`,
      points: incomePoints,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `利润/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, points, "netIncome", { type: "line", yAxisIndex: 1, color: "#0f9f6e" }),
        financialSeries(payload, points, "operatingProfit", { type: "line", yAxisIndex: 1, color: "#c98500" }),
        financialForecastSeries(payload, incomePoints, "forecastRevenue", { name: "预告营收", metricKey: "revenue", type: "bar", color: "#60a5fa" }),
        financialForecastSeries(payload, incomePoints, "forecastNetIncome", { name: "预告归母净利润", metricKey: "netIncome", type: "line", yAxisIndex: 1, color: "#34d399" })
      ]
    },
    {
      id: "financial-chart-cash",
      title: `现金流、自由现金流与现金余额（${quarterCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `现金余额/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "operatingCashFlow", { type: "bar", color: "#0891b2" }),
        financialSeries(payload, points, "freeCashFlow", { type: "bar", color: "#22c55e" }),
        financialSeries(payload, points, "cash", { type: "line", yAxisIndex: 1, color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-quality",
      title: `资产质量（${quarterEndCaption}）`,
      yAxes: [{ type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } }],
      series: [
        financialSeries(payload, points, "accountsReceivable", { type: "bar", color: "#ef4444" }),
        financialSeries(payload, points, "inventory", { type: "bar", color: "#f59e0b" }),
        financialSeries(payload, points, "contractLiabilities", { type: "line", color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-debt",
      title: `总负债与资产负债率（${quarterEndCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: "比例", axisLabel: { formatter: percentAxisFormatter }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "totalLiabilities", { type: "bar", color: "#64748b" }),
        financialSeries(payload, points, "debtAssetRatio", { type: "line", yAxisIndex: 1, color: "#111827" })
      ]
    }
  ];
  $("#financial-charts").innerHTML = chartDefs
    .map((chart) => chartContainer(chart.title, chart.id, chart.wide))
    .join("");
  if (!window.echarts) {
    $("#financial-charts").innerHTML = '<div class="empty-cell">ECharts 加载失败，无法绘制图表。</div>';
    return;
  }
  chartDefs.forEach((definition) => {
    const element = document.getElementById(definition.id);
    if (!element) return;
    const chart = window.echarts.init(element, null, { renderer: "canvas" });
    chart.setOption(
      baseFinancialChartOption(
        definition.title,
        payload,
        definition.points || points,
        definition.yAxes,
        definition.series
      )
    );
    state.financialCharts.push(chart);
  });
}
