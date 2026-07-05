const { fetchFredSeries, fetchWebSearchResults, flattenWebSearchResults } = require("../../clients/web");
const { mapLimit } = require("../../core/async");
const { hasMeaningfulContext } = require("./context");

const US_MACRO_FRED_SERIES = [
  { id: "FEDFUNDS", label: "联邦基金有效利率（月度）" },
  { id: "DGS10", label: "10年期美国国债收益率（日度）" },
  { id: "T10Y2Y", label: "10年-2年美债期限利差（日度）" },
  { id: "CPIAUCSL", label: "美国CPI指数（月度）" },
  { id: "UNRATE", label: "美国失业率（月度）" }
];

function needsWebSupplement(context) {
  return !hasMeaningfulContext(context) || context.status === "partial" || context.status === "missing";
}

function latestIndicator(indicators, id) {
  return indicators.find((item) => item.id === id);
}

function fredIndicatorText(indicator, suffix = "%") {
  if (!indicator) return "";
  return `${indicator.label} ${indicator.value}${suffix}（${indicator.date}，${indicator.source}）`;
}

async function fetchUsMacroPolicySupplement(force = false) {
  const fetched = await mapLimit(US_MACRO_FRED_SERIES, 3, async (series) => {
    try {
      return await fetchFredSeries(series.id, series.label, force);
    } catch (error) {
      return { id: series.id, label: series.label, error: error.message, source: "FRED" };
    }
  });
  const indicators = fetched.filter((item) => Number.isFinite(item.value));
  const failures = fetched.filter((item) => !Number.isFinite(item.value));
  const fedFunds = latestIndicator(indicators, "FEDFUNDS");
  const tenYear = latestIndicator(indicators, "DGS10");
  const curve = latestIndicator(indicators, "T10Y2Y");
  const cpi = latestIndicator(indicators, "CPIAUCSL");
  const unemployment = latestIndicator(indicators, "UNRATE");
  if (!indicators.length) {
    return {
      status: "partial",
      source: "FRED public CSV",
      generatedAt: new Date().toISOString(),
      summary: "尝试联网补充美国宏观数据，但 FRED 指标暂不可用。",
      failures
    };
  }
  return {
    status: "ok",
    source: "FRED public CSV",
    generatedAt: new Date().toISOString(),
    summary: `已联网补充美国宏观指标：${[
      fredIndicatorText(fedFunds),
      fredIndicatorText(tenYear),
      fredIndicatorText(curve),
      cpi ? `${cpi.label} ${cpi.value}（${cpi.date}，${cpi.source}）` : "",
      fredIndicatorText(unemployment)
    ].filter(Boolean).join("；")}。`,
    monetaryPolicy: fedFunds
      ? `联邦基金有效利率为 ${fedFunds.value}%（${fedFunds.date}，FRED），用于判断短端政策利率约束。`
      : "未能取得联邦基金有效利率。",
    liquidity: curve
      ? `10年-2年美债期限利差为 ${curve.value}pct（${curve.date}，FRED），可作为收益率曲线和流动性压力的背景变量。`
      : "未能取得收益率曲线指标。",
    demandEnvironment: [unemployment, cpi]
      .filter(Boolean)
      .map((item) => `${item.label} ${item.value}（${item.date}）`)
      .join("；") || "未能取得失业率或通胀指标。",
    riskFreeRate: tenYear
      ? `10年期美国国债收益率为 ${tenYear.value}%（${tenYear.date}，FRED），可作为美股估值无风险利率背景。`
      : "未能取得10年期美国国债收益率。",
    indicators,
    failures,
    notes: [
      "FRED 指标存在发布频率和节假日滞后，不能替代实时盘口利率。",
      "宏观结论仍需结合公司行业和财报证据交叉验证。"
    ]
  };
}

async function fetchChinaMacroPolicySupplement(force = false) {
  const queries = [
    "中国 货币政策 LPR 社融 M2 PMI 2026 最新",
    "China monetary policy LPR M2 PMI credit growth 2026 latest"
  ];
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, 4));
  const { webResults, failures } = flattenWebSearchResults(searches);
  return {
    status: webResults.length ? "ok" : "partial",
    source: "DuckDuckGo Lite public web search snippets",
    generatedAt: new Date().toISOString(),
    summary: webResults.length
      ? "已联网检索中国货币政策、LPR、社融、M2 和 PMI 相关公开网页摘要；AI 应把这些摘要作为待验证背景变量。"
      : "尝试联网检索中国宏观数据，但未获得可用摘要。",
    monetaryPolicy: "联网摘要见 webResults；需关注 LPR/MLF/逆回购、社融信贷和财政支出节奏。",
    liquidity: "联网摘要见 webResults；需结合社融、M2、信用利差和资本市场流动性验证。",
    demandEnvironment: "联网摘要见 webResults；需结合 PMI、出口、地产链和消费需求验证。",
    riskFreeRate: "未接入稳定的中国国债收益率结构化接口，需以外部摘要或本地配置补充。",
    queries,
    webResults,
    failures,
    notes: ["公开搜索摘要可能有滞后或噪声，不能替代央行/统计局/交易所原文。"]
  };
}

function industrySearchQueries(financials, profile = {}) {
  const year = new Date().getFullYear();
  const name = [profile.name, financials.name, financials.symbol].filter(Boolean).join(" ");
  const industry = [profile.sector, profile.industry].filter(Boolean).join(" ");
  const description = String(profile.businessDescription || "").slice(0, 160);
  const text = [industry, description].join(" ").toLowerCase();
  const queries = [];
  if (financials.market === "cn") {
    queries.push(`${financials.name || financials.symbol} ${industry} 行业景气 订单 价格 供需 ${year}`);
    queries.push(`${industry || financials.name || financials.symbol} 行业 天花板 竞争格局 需求 ${year}`);
  } else {
    queries.push(`${name} ${industry} demand pricing supply industry outlook ${year}`);
    if (/memory|dram|nand|hbm|storage|semiconductor|chip|半导体|存储|芯片/i.test(text)) {
      queries.push(`${name} DRAM NAND HBM pricing supply demand outlook ${year}`);
    } else {
      queries.push(`${industry || name} industry outlook demand supply pricing ${year}`);
    }
  }
  return [...new Set(queries.map((query) => query.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 3);
}

async function fetchIndustryWebSupplement(financials, profile = {}, force = false) {
  const queries = industrySearchQueries(financials, profile);
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, 5));
  const { webResults, failures } = flattenWebSearchResults(searches);
  const status = webResults.length ? "ok" : "partial";
  return {
    status,
    source: "DuckDuckGo Lite public web search snippets",
    generatedAt: new Date().toISOString(),
    sector: profile.sector || "",
    industry: profile.industry || "",
    key: "web:industry-search",
    cycleStage: webResults.length
      ? "已联网检索行业公开网页摘要；AI 需要基于 webResults 中的标题、摘要、来源链接判断景气阶段，不能把搜索结果当作已验证事实。"
      : "未获得可用行业网页摘要，仍只能使用本地默认行业框架和公司财报证据。",
    ceiling: webResults.length
      ? "行业天花板和周期位置需要结合 webResults、公司财报、价格/订单/库存/产能证据交叉验证。"
      : "缺少可用联网行业上下文，无法判断行业天花板。",
    demandDrivers: webResults.map((item) => item.snippet || item.title).filter(Boolean).slice(0, 5),
    supplyConstraints: webResults
      .filter((item) => /supply|capacity|shortage|constraint|库存|供给|产能|供应/i.test(`${item.title} ${item.snippet}`))
      .map((item) => item.snippet || item.title)
      .slice(0, 5),
    risks: webResults
      .filter((item) => /risk|competition|slowdown|price|库存|风险|竞争|价格|回落/i.test(`${item.title} ${item.snippet}`))
      .map((item) => item.snippet || item.title)
      .slice(0, 5),
    queries,
    webResults,
    failures,
    notes: ["搜索摘要只作为外部上下文线索，关键结论仍需优先引用公司财报和公告原文。"]
  };
}


module.exports = {
  US_MACRO_FRED_SERIES,
  needsWebSupplement,
  latestIndicator,
  fredIndicatorText,
  fetchUsMacroPolicySupplement,
  fetchChinaMacroPolicySupplement,
  industrySearchQueries,
  fetchIndustryWebSupplement
};
