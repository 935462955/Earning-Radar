const { readAnalysisContextConfig } = require("../../config/ai");
const { fetchFredSeries, fetchWebSearchResults, flattenWebSearchResults } = require("../../clients/web");
const { mapLimit } = require("../../core/async");
const { normalizeTicker } = require("../../core/symbols");
const {
  fetchNasdaqCompanyProfile,
  fetchSecCompanyProfile,
  fetchAshareCompanyProfile
} = require("../companyProfiles/service");
const { loadTickerMap } = require("../universe");
const { hasMeaningfulContext } = require("./context");
const {
  pctDisplay,
  eastmoneyF10Code,
  eastmoneyF10Url,
  fetchEastmoneyF10Section,
  normalizeEastmoneyBoardCode,
  eastmoneyBoardSecid,
  klineChange,
  fetchEastmoneyBoardMarket,
  latestAshareBusinessSegments,
  summarizeAsharePeerGrowth,
  summarizeAsharePeerValuation,
  summarizeAsharePeerQuality,
  boardTrendSummary,
  fetchAshareIndustryStructuredContext
} = require("./externalAshare");

const ANALYSIS_CONTEXT = readAnalysisContextConfig();

function pickIndustryContext(profile = {}) {
  const views = ANALYSIS_CONTEXT.industryViews || {};
  const targetText = [profile.sector, profile.industry, profile.businessDescription].filter(Boolean).join(" ").toLowerCase();
  for (const [key, value] of Object.entries(views)) {
    if (key === "default") continue;
    if (targetText.includes(String(key).toLowerCase())) {
      return { key, ...value };
    }
  }
  return views.default ? { key: "default", ...views.default } : {};
}

function pickCompanyOverride(financials) {
  const overrides = ANALYSIS_CONTEXT.companyOverrides || {};
  const keys = [
    `${financials.market}:${financials.symbol}`,
    `${financials.market}:${String(financials.symbol || "").toUpperCase()}`,
    String(financials.symbol || ""),
    String(financials.symbol || "").toUpperCase(),
    String(financials.name || "")
  ];
  for (const key of keys) {
    if (overrides[key]) return { key, ...overrides[key] };
  }
  return {};
}

function defaultMacroPolicyContext(financials = {}) {
  const isChina = financials.market === "cn";
  return {
    key: `${financials.market || "global"}:auto-framework`,
    status: "partial",
    source: "系统默认分析框架，未拉取实时央行/统计局/FRED 数据",
    summary: isChina
      ? "未配置实时中国宏观和货币政策数据；本段只能作为A股分析框架，不能替代最新央行、统计局、财政部或交易所披露。"
      : "未配置实时美国宏观和货币政策数据；本段只能作为美股分析框架，不能替代最新FOMC、FRED、公司电话会或行业数据。",
    monetaryPolicy: isChina
      ? "关注社融/信贷扩张、LPR/MLF/逆回购利率、财政支出节奏、地产政策和汇率环境对需求、估值与融资成本的影响。"
      : "关注联邦基金利率路径、长端美债收益率、美元流动性和信用利差对估值、融资成本和下游资本开支的影响。",
    liquidity: isChina
      ? "流动性判断需要结合最新公开市场操作、社融、M2、信用利差和北向/ETF资金数据；当前输入未提供这些实时指标。"
      : "流动性判断需要结合最新FOMC表态、准备金、信用利差和美债收益率曲线；当前输入未提供这些实时指标。",
    demandEnvironment: isChina
      ? "需求环境需结合内需、出口、地产链、制造业PMI和行业订单数据；当前只能从公司财报和经营指标侧面验证。"
      : "需求环境需结合消费、企业IT/资本开支、PMI、库存周期和行业订单；当前只能从公司财报和经营指标侧面验证。",
    riskFreeRate: isChina
      ? "未提供实时国债收益率，无法量化无风险利率变化对估值中枢的影响。"
      : "未提供实时美债收益率，无法量化无风险利率变化对估值中枢的影响。",
    notes: [
      "这是默认框架，不是实时宏观结论。",
      "若需要明确结论，请在 config/analysis-context.local.json 填写最新宏观政策、利率、流动性和需求环境。"
    ]
  };
}

function inferIndustryTheme(profile = {}) {
  const text = [profile.sector, profile.industry, profile.businessDescription].filter(Boolean).join(" ").toLowerCase();
  const hasAny = (terms) => terms.some((term) => text.includes(term));
  if (hasAny(["memory", "dram", "nand", "storage", "semiconductor", "chip", "半导体", "存储", "芯片"])) {
    return {
      key: "auto:存储/半导体",
      cycleStage: "自动识别为存储/半导体链条；该行业通常强周期，景气度需要结合DRAM/NAND/HBM价格、库存周期、资本开支纪律和下游AI/服务器需求验证。",
      ceiling: "行业天花板主要取决于AI服务器和数据中心需求、终端设备换机周期、先进制程/封装能力，以及供给端扩产节奏；当前未接入实时价格和库存数据，不能直接判断周期顶部。",
      demandDrivers: ["AI服务器和数据中心内存/存储需求", "PC/手机/汽车电子库存回补", "高带宽内存和高性能存储升级"],
      supplyConstraints: ["先进制程和高端产品良率爬坡", "资本开支纪律", "行业集中度和产能释放节奏"],
      risks: ["存储价格回落", "下游库存重新累积", "扩产导致供给压力", "客户资本开支放缓"]
    };
  }
  if (hasAny(["pcb", "printed circuit", "electronic component", "电子元件", "印制电路", "连接器", "消费电子"])) {
    return {
      key: "auto:电子元件/PCB",
      cycleStage: "自动识别为电子元件/PCB或消费电子链条；景气度需要结合AI服务器、汽车电子、消费电子复苏、客户订单和产能利用率验证。",
      ceiling: "行业天花板取决于高端产品占比、核心客户份额、技术升级和下游新品周期；当前未接入实时订单和价格数据，不能直接判断周期顶部。",
      demandDrivers: ["AI服务器和高速通信硬件升级", "汽车电子渗透", "消费电子新品周期", "核心客户份额提升"],
      supplyConstraints: ["高端产线认证和良率", "核心客户导入节奏", "原材料和产能瓶颈"],
      risks: ["消费电子需求不及预期", "客户集中度高", "价格竞争", "扩产后产能利用率下降"]
    };
  }
  if (hasAny(["software", "cloud", "saas", "软件", "云", "互联网"])) {
    return {
      key: "auto:软件/云服务",
      cycleStage: "自动识别为软件/云服务链条；景气度需要结合企业IT预算、续费率、净收入留存、云迁移和AI产品商业化验证。",
      ceiling: "行业天花板取决于可服务市场、客户渗透率、ARPU提升和产品平台化能力；当前未接入实时行业预算数据。",
      demandDrivers: ["企业数字化和AI应用", "云迁移", "续费和交叉销售", "成本优化后的IT预算恢复"],
      supplyConstraints: ["产品研发效率", "算力和云成本", "销售渠道扩张"],
      risks: ["客户预算收缩", "竞争加剧", "获客成本上升", "AI投入短期压制利润率"]
    };
  }
  if (hasAny(["pharma", "biotech", "drug", "medical", "制药", "生物", "医疗"])) {
    return {
      key: "auto:医药/生物科技",
      cycleStage: "自动识别为医药或生物科技链条；景气度需要结合核心产品放量、临床/审批节点、医保/支付政策和研发管线验证。",
      ceiling: "行业天花板取决于适应症空间、竞争格局、专利保护和商业化能力；当前未接入实时临床和政策数据。",
      demandDrivers: ["核心产品放量", "新适应症拓展", "临床或审批进展", "支付覆盖改善"],
      supplyConstraints: ["产能和质量体系", "专利与独占期", "渠道和准入"],
      risks: ["临床失败", "竞品冲击", "价格/支付压力", "专利悬崖"]
    };
  }
  return {
    key: "auto:通用行业框架",
    cycleStage: "未匹配到专门行业上下文；只能基于公司行业分类、主营简介和财务指标做框架性判断。",
    ceiling: "行业天花板需结合公司可服务市场、需求增速、竞争格局、供给扩张和价格趋势；当前未接入实时行业数据库。",
    demandDrivers: ["收入增速", "订单/客户需求", "新品或新市场拓展", "行业资本开支或消费周期"],
    supplyConstraints: ["产能", "技术壁垒", "渠道和客户认证", "原材料或人力成本"],
    risks: ["需求不及预期", "竞争加剧", "价格下行", "扩产或费用投入压制利润"]
  };
}

function defaultIndustryContext(profile = {}) {
  const theme = inferIndustryTheme(profile);
  return {
    status: "partial",
    source: "系统根据公司行业、主营简介和通用行业框架自动生成，未接入实时行业数据库",
    sector: profile.sector || "",
    industry: profile.industry || "",
    ...theme,
    notes: [
      "这是默认行业框架，不是实时行业景气结论。",
      "若需要更强结论，请在 config/analysis-context.local.json 为对应行业填写 cycleStage、ceiling、demandDrivers、supplyConstraints 和 risks。"
    ]
  };
}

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

async function supplementExternalAnalysisContext(financials, profile, baseExternal, force = false) {
  const external = baseExternal || externalAnalysisContext(financials, profile);
  const macroPromise = needsWebSupplement(external.macroPolicy)
    ? financials.market === "cn"
      ? fetchChinaMacroPolicySupplement(force)
      : fetchUsMacroPolicySupplement(force)
    : Promise.resolve(null);
  let structuredIndustrySupplement = null;
  if (financials.market === "cn" && needsWebSupplement(external.industryView)) {
    try {
      structuredIndustrySupplement = await fetchAshareIndustryStructuredContext(financials, profile, force);
    } catch (error) {
      structuredIndustrySupplement = {
        status: "partial",
        source: "东方财富 F10 + 东方财富板块行情",
        generatedAt: new Date().toISOString(),
        reason: `东方财富结构化行业数据获取失败：${error.message}`
      };
    }
  }
  const industryWebPromise =
    needsWebSupplement(external.industryView) && structuredIndustrySupplement?.status !== "ok"
      ? fetchIndustryWebSupplement(financials, profile, force)
      : Promise.resolve(null);
  const [macroSupplement, industrySupplement] = await Promise.all([macroPromise, industryWebPromise]);
  const industryContext =
    structuredIndustrySupplement?.status === "ok"
      ? {
          ...external.industryView,
          ...structuredIndustrySupplement,
          baseContext: external.industryView,
          webSupplement: industrySupplement || null
        }
      : industrySupplement?.status === "ok"
        ? { ...external.industryView, ...industrySupplement, baseContext: external.industryView }
        : external.industryView;
  return {
    ...external,
    source: (macroSupplement || industrySupplement || structuredIndustrySupplement?.status === "ok")
      ? "local analysis context config + public web/东方财富结构化补充"
      : external.source,
    generatedAt: new Date().toISOString(),
    macroPolicy: macroSupplement?.status === "ok"
      ? { ...external.macroPolicy, ...macroSupplement, baseContext: external.macroPolicy }
      : external.macroPolicy,
    industryView: industryContext,
    webSupplement: {
      generatedAt: new Date().toISOString(),
      macroPolicy: macroSupplement,
      industryView: industrySupplement,
      structuredIndustryView: structuredIndustrySupplement
    },
    missingContextPolicy:
      "若 macroPolicy 或 industryView 来自 public web supplement 或东方财富结构化补充，可以作为联网补充证据；若仍为 partial，必须说明缺少实时原始数据，不能编造。companyOverride 为空时不能凭空判断公司竞争格局。"
  };
}

async function getFinancialCompanyContext(financials) {
  try {
    if (financials.market === "cn") {
      return await fetchAshareCompanyProfile(financials.symbol, false);
    }
    const normalized = normalizeTicker(financials.symbol);
    const tickerMap = await loadTickerMap(false);
    const company = tickerMap.get(normalized);
    let profile;
    try {
      profile = await fetchNasdaqCompanyProfile(normalized, false);
    } catch {
      // Fall back to SEC below.
    }
    if (!profile?.businessDescription && !profile?.industry && !profile?.sector) {
      profile = await fetchSecCompanyProfile(normalized, company, false);
    }
    return profile || { symbol: normalized, status: "empty" };
  } catch (error) {
    return {
      symbol: financials.symbol,
      status: "error",
      error: error.message,
      businessDescription: ""
    };
  }
}

function externalAnalysisContext(financials, profile) {
  const configuredMacro = ANALYSIS_CONTEXT.macroPolicy || {};
  const configuredIndustry = pickIndustryContext(profile);
  return {
    source: "local analysis context config",
    generatedAt: ANALYSIS_CONTEXT.generatedAt || "",
    macroPolicy: hasMeaningfulContext(configuredMacro)
      ? { source: "config/analysis-context.local.json", status: "ok", ...configuredMacro }
      : defaultMacroPolicyContext(financials),
    industryView: hasMeaningfulContext(configuredIndustry)
      ? { source: "config/analysis-context.local.json", status: "ok", ...configuredIndustry }
      : defaultIndustryContext(profile),
    companyOverride: pickCompanyOverride(financials),
    missingContextPolicy:
      "如果 macroPolicy 或 industryView 的 status 为 partial，必须说明这是默认框架而非实时外部结论；companyOverride 为空时不能凭空判断公司竞争格局。"
  };
}

module.exports = {
  ANALYSIS_CONTEXT,
  pickIndustryContext,
  pickCompanyOverride,
  defaultMacroPolicyContext,
  inferIndustryTheme,
  defaultIndustryContext,
  pctDisplay,
  eastmoneyF10Code,
  eastmoneyF10Url,
  fetchEastmoneyF10Section,
  normalizeEastmoneyBoardCode,
  eastmoneyBoardSecid,
  klineChange,
  fetchEastmoneyBoardMarket,
  latestAshareBusinessSegments,
  summarizeAsharePeerGrowth,
  summarizeAsharePeerValuation,
  summarizeAsharePeerQuality,
  boardTrendSummary,
  fetchAshareIndustryStructuredContext,
  US_MACRO_FRED_SERIES,
  needsWebSupplement,
  latestIndicator,
  fredIndicatorText,
  fetchUsMacroPolicySupplement,
  fetchChinaMacroPolicySupplement,
  industrySearchQueries,
  fetchIndustryWebSupplement,
  supplementExternalAnalysisContext,
  getFinancialCompanyContext,
  externalAnalysisContext
};
