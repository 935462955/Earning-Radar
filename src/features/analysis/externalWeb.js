const { fetchFredSeries, fetchWebSearchResults } = require("../../clients/web");
const { mapLimit } = require("../../core/async");
const { hasMeaningfulContext } = require("./context");
const {
  fetchResearchUrlSource,
  researchSearchImpact
} = require("../research/sourceExtraction");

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

function dedupeWebResults(searches = [], limit = 12) {
  const webResults = [];
  const failures = [];
  const seen = new Set();
  for (const item of searches || []) {
    const query = item?.query || item?.item || "";
    if (item?.error) {
      failures.push({ query, reason: item.error });
      continue;
    }
    if (Array.isArray(item?.failures)) {
      for (const failure of item.failures) {
        failures.push({ query, reason: failure.reason || String(failure), source: failure.source || "" });
      }
    }
    if (!Array.isArray(item?.results)) {
      failures.push({ query, reason: "搜索结果结构缺少 results 数组" });
      continue;
    }
    for (const result of item.results) {
      const url = String(result?.url || "").trim();
      if (!url || seen.has(url)) continue;
      if (resultLooksNoise(result)) continue;
      seen.add(url);
      webResults.push({ ...result, url, query });
      if (webResults.length >= limit) break;
    }
    if (webResults.length >= limit) break;
  }
  return { webResults, failures };
}

function resultLooksFetchable(result = {}) {
  const url = String(result.url || "");
  if (!/^https?:\/\//i.test(url)) return false;
  if (/duckduckgo\.com|google\.com|bing\.com|baidu\.com/i.test(url)) return false;
  if (/\.(?:jpg|jpeg|png|gif|webp|svg|zip|rar)(?:[?#]|$)/i.test(url)) return false;
  return true;
}

function resultLooksNoise(result = {}) {
  const body = `${result.title || ""} ${result.url || ""} ${result.snippet || ""}`;
  return /百度百科|baike\.baidu\.com|汉语汉字|汉语国学|汉典|zidian|zdic\.net|hanyuguoxue\.com/i.test(body);
}

function timingDuration(startedAtMs) {
  return Math.max(0, Date.now() - startedAtMs);
}

function compactTimingItem(item = {}) {
  return {
    type: item.type || "",
    status: item.status || "",
    label: String(item.label || item.query || item.title || item.url || "").slice(0, 120),
    url: item.url || "",
    durationMs: Math.max(0, Number(item.durationMs) || 0),
    count: Math.max(0, Number(item.count) || 0),
    reason: String(item.reason || "").slice(0, 160)
  };
}

function slowestTimingItems(items = [], limit = 3) {
  return items
    .map(compactTimingItem)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, limit);
}

async function fetchWebDocumentsFromResults(webResults = [], force = false, options = {}) {
  const focusKeywords = options.focusKeywords || [];
  const selected = webResults
    .filter(resultLooksFetchable)
    .map((result, index) => ({
      result,
      index,
      impact: researchSearchImpact(result, result.query || "", index, focusKeywords)
    }))
    .sort((a, b) => b.impact.impactScore - a.impact.impactScore || a.index - b.index)
    .slice(0, options.limit || 4);
  const timings = Array.isArray(options.timings) ? options.timings : null;
  const documents = await mapLimit(selected, 2, async (selection) => {
    const { result, impact } = selection;
    const startedAtMs = Date.now();
    try {
      const doc = await fetchResearchUrlSource(result.url, force, {
        type: options.type || "web-supplement",
        title: result.title,
        sourceKind: options.sourceKind || "联网补充正文",
        ...impact
      });
      const durationMs = timingDuration(startedAtMs);
      timings?.push({
        type: "document",
        status: doc.status === "ok" && doc.textSample ? "ok" : doc.status || "failed",
        label: result.title || result.url,
        url: result.url,
        durationMs,
        count: doc.textSample ? 1 : 0,
        reason: doc.reason || doc.error || ""
      });
      return { ...doc, fetchDurationMs: durationMs };
    } catch (error) {
      const durationMs = timingDuration(startedAtMs);
      timings?.push({
        type: "document",
        status: "failed",
        label: result.title || result.url,
        url: result.url,
        durationMs,
        reason: error.message
      });
      throw error;
    }
  });
  return documents.map((doc, index) => ({
    ...doc,
    query: selected[index]?.result?.query || "",
    snippet: selected[index]?.result?.snippet || "",
    searchTitle: selected[index]?.result?.title || ""
  }));
}

function webSupplementStatus(webResults = [], documents = []) {
  if (documents.some((doc) => doc.status === "ok" && doc.textSample)) return "ok";
  if (webResults.length) return "partial";
  return "partial";
}

function webEvidenceNotes(webResults = [], documents = []) {
  const okDocs = documents.filter((doc) => doc.status === "ok");
  const emptyDocs = documents.filter((doc) => doc.status !== "ok");
  const notes = [];
  if (okDocs.length) notes.push(`已抓取 ${okDocs.length} 个公开网页/PDF 正文摘要，可作为外部证据。`);
  if (webResults.length) notes.push(`搜索命中 ${webResults.length} 条公开网页结果；未抓到正文的结果只能作为待验证线索。`);
  if (emptyDocs.length) notes.push(`${emptyDocs.length} 个网页/PDF 未抓到正文或被拦截。`);
  return notes;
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
    "中国人民银行 2026 货币政策 LPR 社融 M2 最新",
    "国家统计局 2026 PMI 工业利润 经济运行 最新",
    "China monetary policy LPR M2 PMI credit growth 2026 latest"
  ];
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, 4));
  const { webResults: rawWebResults, failures } = dedupeWebResults(searches, 8);
  const webResults = filterRelevantWebResults(
    rawWebResults,
    ["LPR", "社融", "M2", "PMI", "货币政策", "央行", "中国人民银行", "国家统计局", "财政", "credit growth", "monetary"],
    0
  );
  const documents = await fetchWebDocumentsFromResults(webResults, force, {
    limit: 3,
    sourceKind: "宏观政策联网补充",
    focusKeywords: ["LPR", "社融", "M2", "PMI", "货币政策", "央行", "财政"]
  });
  const okDocs = documents.filter((doc) => doc.status === "ok");
  return {
    status: okDocs.length ? "ok" : webResults.length ? "partial" : "partial",
    source: okDocs.length
      ? "DuckDuckGo Lite public web search + fetched public webpages"
      : "DuckDuckGo Lite public web search snippets",
    generatedAt: new Date().toISOString(),
    summary: okDocs.length
      ? "已联网检索并抓取中国货币政策、LPR、社融、M2 和 PMI 相关公开网页正文摘要；AI 可作为宏观背景证据使用，并需标注来源。"
      : webResults.length
        ? "已联网检索中国货币政策、LPR、社融、M2 和 PMI 相关公开网页摘要；AI 应把这些摘要作为待验证背景变量。"
      : "尝试联网检索中国宏观数据，但未获得可用摘要。",
    monetaryPolicy: "联网摘要见 webResults；需关注 LPR/MLF/逆回购、社融信贷和财政支出节奏。",
    liquidity: "联网摘要见 webResults；需结合社融、M2、信用利差和资本市场流动性验证。",
    demandEnvironment: "联网摘要见 webResults；需结合 PMI、出口、地产链和消费需求验证。",
    riskFreeRate: "未接入稳定的中国国债收益率结构化接口，需以外部摘要或本地配置补充。",
    queries,
    webResults,
    documents,
    failures,
    notes: [
      ...webEvidenceNotes(webResults, documents),
      "公开搜索摘要和网页正文可能有滞后或噪声，不能替代央行/统计局/交易所原文。"
    ]
  };
}

function industrySearchQueries(financials, profile = {}) {
  const year = new Date().getFullYear();
  const name = [financials.symbol, profile.chineseName, profile.name, financials.name].filter(Boolean).join(" ");
  const industry = [profile.sector, profile.industry].filter(Boolean).join(" ");
  const description = String(profile.businessDescription || "").slice(0, 160);
  const text = [industry, description].join(" ").toLowerCase();
  const queries = [];
  if (financials.market === "cn") {
    queries.push(`${name} ${industry} 股票 行业景气 订单 价格 供需 ${year}`);
    queries.push(`${industry || name} ${name} 行业 天花板 竞争格局 需求 ${year}`);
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

function uniqueParts(parts = []) {
  const seen = new Set();
  return parts
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .filter((part) => {
      const key = part.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function companySearchQueries(financials, profile = {}) {
  const year = new Date().getFullYear();
  const symbol = String(financials.symbol || "").trim();
  const names = uniqueParts([profile.chineseName, profile.name, financials.name]);
  const name = uniqueParts([symbol, ...names]).join(" ");
  const industry = [profile.sector, profile.industry].filter(Boolean).join(" ");
  const description = String(profile.businessDescription || "").replace(/\s+/g, " ").slice(0, 120);
  const queries = [];
  if (financials.market === "cn") {
    queries.push(`${name} 股票 市场份额 竞争格局 定价权 客户认证 专利 壁垒 ${year}`);
    queries.push(`${name} ${industry || description} 股票 调研 订单 价格 产能 客户 ${year}`);
    queries.push(`${name} 股票 替代风险 竞争对手 行业地位 产品壁垒 ${year}`);
  } else {
    queries.push(`${name} market share competitors pricing power customers patents moat ${year}`);
    queries.push(`${name} ${industry || description} investor relations backlog pricing demand customer concentration ${year}`);
    queries.push(`${name} competitive position replacement risk industry outlook ${year}`);
  }
  return [...new Set(queries.map((query) => query.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 4);
}

function companyRelevanceTerms(financials, profile = {}) {
  const terms = uniqueParts([
    financials.symbol,
    financials.name,
    profile.chineseName,
    profile.name,
    profile.industry,
    profile.sector
  ]);
  return terms.filter((term) => term.length >= 2);
}

function industryRelevanceTerms(financials, profile = {}) {
  const terms = uniqueParts([
    financials.symbol,
    financials.name,
    profile.chineseName,
    profile.name,
    profile.industry
  ]);
  return terms.filter((term) => term.length >= 3 || /^\d{4,}$/.test(term));
}

function filterRelevantWebResults(webResults = [], terms = [], fallbackLimit = 8) {
  if (!terms.length) return webResults;
  const relevant = webResults.filter((result) => {
    const body = `${result.title || ""} ${result.snippet || ""} ${result.url || ""}`.toLowerCase();
    return terms.some((term) => body.includes(term.toLowerCase()));
  });
  return relevant.length ? relevant : webResults.slice(0, fallbackLimit);
}

async function fetchIndustryWebSupplement(financials, profile = {}, force = false) {
  const queries = industrySearchQueries(financials, profile);
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, 5));
  const { webResults: rawWebResults, failures } = dedupeWebResults(searches, 10);
  const webResults = filterRelevantWebResults(rawWebResults, industryRelevanceTerms(financials, profile), 8).slice(0, 10);
  const documents = await fetchWebDocumentsFromResults(webResults, force, {
    limit: 4,
    sourceKind: "行业景气联网补充",
    focusKeywords: ["行业景气", "订单", "价格", "库存", "供需", "capex", "demand", "pricing", "supply", "inventory"]
  });
  const status = webSupplementStatus(webResults, documents);
  return {
    status,
    source: documents.some((doc) => doc.status === "ok")
      ? "DuckDuckGo Lite public web search + fetched public webpages"
      : "DuckDuckGo Lite public web search snippets",
    generatedAt: new Date().toISOString(),
    sector: profile.sector || "",
    industry: profile.industry || "",
    key: "web:industry-search",
    cycleStage: webResults.length
      ? "已联网检索行业公开网页摘要，并尽量抓取正文；AI 需要优先基于 documents 正文摘要，其次基于 webResults 标题/摘要判断景气阶段，不能把搜索结果当作已验证事实。"
      : "未获得可用行业网页摘要，仍只能使用本地默认行业框架和公司财报证据。",
    ceiling: webResults.length
      ? "行业天花板和周期位置需要结合联网 documents/webResults、公司财报、价格/订单/库存/产能证据交叉验证。"
      : "服务端搜索暂未取得行业上下文，模型必须继续联网检索行业天花板证据。",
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
    documents,
    failures,
    notes: [
      ...webEvidenceNotes(webResults, documents),
      "联网正文可作为外部证据，搜索摘要只作为线索；关键结论仍需优先引用公司财报和公告原文。"
    ]
  };
}

async function fetchCompanyWebSupplement(financials, profile = {}, force = false) {
  const queries = companySearchQueries(financials, profile);
  const searches = await mapLimit(queries, 2, (query) => fetchWebSearchResults(query, force, 5));
  const { webResults: rawWebResults, failures } = dedupeWebResults(searches, 12);
  const webResults = filterRelevantWebResults(rawWebResults, companyRelevanceTerms(financials, profile), 8).slice(0, 10);
  const documents = await fetchWebDocumentsFromResults(webResults, force, {
    limit: 5,
    sourceKind: "公司壁垒/竞争格局联网补充",
    focusKeywords: [
      "市场份额",
      "竞争格局",
      "定价权",
      "客户认证",
      "专利",
      "壁垒",
      "替代",
      "market share",
      "competitor",
      "pricing power",
      "patent",
      "moat"
    ]
  });
  const okDocs = documents.filter((doc) => doc.status === "ok");
  return {
    status: okDocs.length ? "ok" : webResults.length ? "partial" : "partial",
    source: okDocs.length
      ? "DuckDuckGo Lite public web search + fetched public webpages"
      : "DuckDuckGo Lite public web search snippets",
    generatedAt: new Date().toISOString(),
    key: "web:company-competitive-context",
    summary: okDocs.length
      ? "已联网抓取公司壁垒、竞争格局、客户、专利、定价权或替代风险相关网页正文摘要；AI 可用作外部证据并需标注来源。"
      : webResults.length
        ? "已联网检索公司壁垒、竞争格局、客户、专利、定价权或替代风险相关网页摘要；AI 只能作为待验证线索使用。"
        : "未获得公司壁垒和竞争格局的可用联网资料。",
    moatEvidence: okDocs.map((doc) => doc.textSample).filter(Boolean).slice(0, 3),
    competitionEvidence: webResults
      .filter((item) => /竞争|市场份额|市占率|competitor|market share|competitive/i.test(`${item.title} ${item.snippet}`))
      .map((item) => item.snippet || item.title)
      .slice(0, 5),
    pricingEvidence: webResults
      .filter((item) => /价格|定价|pricing|price|margin/i.test(`${item.title} ${item.snippet}`))
      .map((item) => item.snippet || item.title)
      .slice(0, 5),
    customerEvidence: webResults
      .filter((item) => /客户|认证|订单|customer|certification|backlog|order/i.test(`${item.title} ${item.snippet}`))
      .map((item) => item.snippet || item.title)
      .slice(0, 5),
    queries,
    webResults,
    documents,
    failures,
    notes: [
      ...webEvidenceNotes(webResults, documents),
      "公司壁垒和定价权结论必须和财务毛利率、现金流、客户集中、合同负债、订单或公告原文交叉验证。"
    ]
  };
}

async function fetchTargetedWebSupplement(queries = [], financials = {}, profile = {}, force = false, options = {}) {
  const totalStartedAtMs = Date.now();
  const progress = typeof options.progress === "function" ? options.progress : null;
  const cleanQueries = [...new Set((queries || []).map((query) => String(query || "").replace(/\s+/g, " ").trim()).filter(Boolean))]
    .slice(0, options.queryLimit || 14);
  if (!cleanQueries.length) {
    return {
      status: "missing",
      source: "gap planner",
      generatedAt: new Date().toISOString(),
      key: "web:financial-gap-supplement",
      summary: "没有新的补证查询。",
      queries: [],
      webResults: [],
      documents: [],
      failures: [],
      notes: ["AI 缺口检查未生成可执行补搜。"]
    };
  }
  const gapPlan = options.gapPlan || null;
  const gapFocusKeywords = [
    ...((Array.isArray(gapPlan?.categories) ? gapPlan.categories : []).map((item) => item.label || item.key)),
    ...((Array.isArray(gapPlan?.checksToSupplement) ? gapPlan.checksToSupplement : []).flatMap((item) => [
      item.label,
      ...(Array.isArray(item.gaps) ? item.gaps : [])
    ])),
    ...(Array.isArray(options.focusKeywords) ? options.focusKeywords : [])
  ].filter(Boolean);
  const searchTimings = [];
  const documentTimings = [];
  const searchStartedAtMs = Date.now();
  progress?.("第 1 步：搜索公开网页", { phase: "search", queries: cleanQueries.length, searchConcurrency: 2 });
  const searches = await mapLimit(cleanQueries, 2, async (query) => {
    const startedAtMs = Date.now();
    try {
      const result = await fetchWebSearchResults(query, force, options.resultsPerQuery || 5);
      const resultCount = Array.isArray(result?.results) ? result.results.length : 0;
      searchTimings.push({
        type: "search",
        status: result?.error ? "failed" : "ok",
        label: query,
        query,
        durationMs: timingDuration(startedAtMs),
        count: resultCount,
        reason: result?.error || ""
      });
      return result;
    } catch (error) {
      searchTimings.push({
        type: "search",
        status: "failed",
        label: query,
        query,
        durationMs: timingDuration(startedAtMs),
        reason: error.message
      });
      throw error;
    }
  });
  const searchMs = timingDuration(searchStartedAtMs);
  progress?.("第 2 步：去重并筛选相关结果", { phase: "filter", queries: cleanQueries.length, searchMs });
  const dedupeStartedAtMs = Date.now();
  const { webResults: rawWebResults, failures } = dedupeWebResults(searches, options.resultLimit || 20);
  const dedupeMs = timingDuration(dedupeStartedAtMs);
  const relevanceTerms = uniqueParts([
    ...companyRelevanceTerms(financials, profile),
    profile.industry,
    profile.sector,
    "PE",
    "PB",
    "PS",
    "PEG",
    "订单",
    "供需",
    "主营产品",
    "收入构成",
    "新产品",
    "市场规模",
    "渗透率",
    "扩产周期",
    "客户认证",
    "达产",
    "估值",
    "增持",
    "减持",
    "机构",
    "stock",
    "earnings",
    "valuation",
    ...gapFocusKeywords
  ]);
  const filterStartedAtMs = Date.now();
  const webResults = filterRelevantWebResults(rawWebResults, relevanceTerms, options.fallbackLimit || 16).slice(0, options.resultLimit || 20);
  const filterMs = timingDuration(filterStartedAtMs);
  progress?.("第 3 步：抓取网页/PDF正文", {
    phase: "fetch_documents",
    rawResults: rawWebResults.length,
    results: webResults.length,
    documentLimit: options.documentLimit || 8,
    documentConcurrency: 2
  });
  const fetchStartedAtMs = Date.now();
  const documents = await fetchWebDocumentsFromResults(webResults, force, {
    limit: options.documentLimit || 8,
    sourceKind: "财务分析缺口联网补证",
    timings: documentTimings,
    focusKeywords: [
      ...relevanceTerms,
      "市场份额",
      "竞争格局",
      "定价权",
      "客户认证",
      "主营产品",
      "收入构成",
      "赚钱方式",
      "新产品",
      "商业化",
      "市场规模",
      "渗透率",
      "扩产周期",
      "项目建设",
      "达产",
      "良率爬坡",
      "合同负债",
      "预收",
      "库存",
      "产能",
      "满产",
      "涨价",
      "估值",
      "PE",
      "PB",
      "PS",
      "PEG",
      "institutional",
      "insider",
      "backlog",
      "pricing"
    ]
  });
  const fetchMs = timingDuration(fetchStartedAtMs);
  const okDocs = documents.filter((doc) => doc.status === "ok" && doc.textSample);
  const timing = {
    totalMs: timingDuration(totalStartedAtMs),
    searchMs,
    dedupeMs,
    filterMs,
    fetchMs,
    queryCount: cleanQueries.length,
    searchConcurrency: 2,
    documentConcurrency: 2,
    rawResultCount: rawWebResults.length,
    resultCount: webResults.length,
    selectedDocumentCount: documentTimings.length,
    fetchedDocumentCount: okDocs.length,
    failedSearchCount: searchTimings.filter((item) => item.status !== "ok").length,
    failedDocumentCount: documentTimings.filter((item) => item.status !== "ok").length,
    slowSearches: slowestTimingItems(searchTimings, 3),
    slowDocuments: slowestTimingItems(documentTimings, 3)
  };
  progress?.("第 4 步：补证资料整理完成", {
    phase: "done",
    searchMs,
    fetchMs,
    results: webResults.length,
    documents: okDocs.length
  });
  return {
    status: okDocs.length ? "ok" : webResults.length ? "partial" : "missing",
    source: okDocs.length
      ? "DuckDuckGo Lite public web search + fetched public webpages"
      : webResults.length
        ? "DuckDuckGo Lite public web search snippets"
        : "DuckDuckGo Lite public web search",
    generatedAt: new Date().toISOString(),
    key: "web:financial-gap-supplement",
    gapPlan: gapPlan
      ? {
        summary: gapPlan.summary || "",
        categories: gapPlan.categories || [],
        industryClassification: gapPlan.industryClassification || null,
        checksToSupplement: gapPlan.checksToSupplement || [],
        remainingGaps: gapPlan.remainingGaps || []
      }
      : undefined,
    summary: okDocs.length
      ? `针对 AI 证据缺口补搜 ${cleanQueries.length} 条查询，并抓取 ${okDocs.length} 个公开网页/PDF 正文摘要。`
      : webResults.length
        ? `针对 AI 证据缺口补搜 ${cleanQueries.length} 条查询，命中 ${webResults.length} 条摘要；未抓到足够正文时只能作为待验证线索。`
        : `针对 AI 证据缺口补搜 ${cleanQueries.length} 条查询，但未获得可用公开结果。`,
    queries: cleanQueries,
    webResults,
    documents,
    timing,
    failures,
    notes: [
      ...webEvidenceNotes(webResults, documents),
      "本补证由 AI 缺口检查触发；documents 正文摘要证据强于 webResults 搜索摘要。",
      "若仍缺估值、供需、管理层或机构证据，下一轮 AI 必须在 gapReview.remainingGaps 中明确保留，并说明已自动查询但未找到可验证证据。"
    ]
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
  companySearchQueries,
  fetchIndustryWebSupplement,
  fetchCompanyWebSupplement,
  fetchTargetedWebSupplement
};
