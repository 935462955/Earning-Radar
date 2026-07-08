const { readAnalysisContextConfig } = require("../../config/ai");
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
const {
  US_MACRO_FRED_SERIES,
  needsWebSupplement,
  latestIndicator,
  fredIndicatorText,
  fetchUsMacroPolicySupplement,
  fetchChinaMacroPolicySupplement,
  industrySearchQueries,
  fetchIndustryWebSupplement,
  fetchCompanyWebSupplement
} = require("./externalWeb");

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
  const companyWebPromise = needsWebSupplement(external.companyOverride)
    ? fetchCompanyWebSupplement(financials, profile, force)
    : Promise.resolve(null);
  const [macroSupplement, industrySupplement, companySupplement] = await Promise.all([
    macroPromise,
    industryWebPromise,
    companyWebPromise
  ]);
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
        : industrySupplement?.status === "partial" && industrySupplement.webResults?.length
          ? { ...external.industryView, ...industrySupplement, baseContext: external.industryView }
          : external.industryView;
  const companyContext =
    companySupplement && (companySupplement.status === "ok" || companySupplement.webResults?.length)
      ? { ...external.companyOverride, ...companySupplement, baseContext: external.companyOverride }
      : external.companyOverride;
  const hasSupplement =
    macroSupplement ||
    industrySupplement ||
    companySupplement ||
    structuredIndustrySupplement?.status === "ok";
  return {
    ...external,
    source: hasSupplement
      ? "local analysis context config + public web/东方财富结构化补充"
      : external.source,
    generatedAt: new Date().toISOString(),
    macroPolicy: macroSupplement && (macroSupplement.status === "ok" || macroSupplement.webResults?.length)
      ? { ...external.macroPolicy, ...macroSupplement, baseContext: external.macroPolicy }
      : external.macroPolicy,
    industryView: industryContext,
    companyOverride: companyContext,
    webSupplement: {
      generatedAt: new Date().toISOString(),
      macroPolicy: macroSupplement,
      industryView: industrySupplement,
      structuredIndustryView: structuredIndustrySupplement,
      companyOverride: companySupplement
    },
    missingContextPolicy:
      "若 macroPolicy、industryView 或 companyOverride 来自 public web supplement、网页/PDF 正文摘要或东方财富结构化补充，可以作为联网补充证据；documents 正文强于 webResults 搜索摘要。若只有搜索摘要，必须标为待验证线索；若仍无资料，必须说明缺少实时原始数据，不能编造。"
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
  fetchCompanyWebSupplement,
  supplementExternalAnalysisContext,
  getFinancialCompanyContext,
  externalAnalysisContext
};
