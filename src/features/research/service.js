const {
  RESEARCH_ANALYSIS_TTL,
  RESEARCH_DISCOVERY_RESULT_LIMIT,
  RESEARCH_DISCOVERY_FETCH_LIMIT
} = require("../../config/serviceSettings");
const { mapLimit } = require("../../core/async");
const { hashKey, readCache, writeCache } = require("../../core/cache");
const { stableAnalysisInputForHash } = require("../analysis/context");
const {
  ANALYSIS_PROVIDER,
  callConfiguredResearchAnalysisProvider
} = require("../analysis/providers");
const {
  normalizeResearchUrl,
  researchUrlInputItems,
  parseResearchUrls,
  trimResearchText,
  fetchResearchUrlSource,
  fetchResearchSearchSources,
  normalizeResearchLookbackDays,
  researchTimeWindow,
  buildResearchAnalysisContext
} = require("./sources");

async function getResearchAnalysis(input = {}, force = false) {
  const rawUrlValue = input.urls || input.sourceUrls || "";
  const urls = parseResearchUrls(rawUrlValue);
  const invalidUrlSources = researchUrlInputItems(rawUrlValue)
    .filter((item) => !normalizeResearchUrl(item))
    .slice(0, 12)
    .map((item) => ({
      type: "url",
      url: item,
      title: "无效链接",
      status: "failed",
      reason: "链接不是有效的 http/https URL",
      charCount: 0,
      textSample: ""
    }));
  const text = String(input.text || input.manualText || "").trim();
  const focus = String(input.focus || input.keywords || "").trim();
  const lookbackDays = normalizeResearchLookbackDays(input.lookbackDays ?? input.timeRangeDays ?? input.days);
  const timeWindow = researchTimeWindow({ lookbackDays });
  const requestedAutoDiscover =
    input.autoDiscover === true ||
    input.autoDiscover === 1 ||
    String(input.autoDiscover || "").toLowerCase() === "true";
  const autoDiscover = requestedAutoDiscover || (!urls.length && !text && !focus);
  const cacheInput = { urls, text, focus, autoDiscover, lookbackDays };
  const inputHash = hashKey(JSON.stringify(stableAnalysisInputForHash(cacheInput)));
  const cacheName = `llm-research-analysis-v2-${ANALYSIS_PROVIDER}-${inputHash}.json`;
  if (!force) {
    const cached = await readCache(cacheName, RESEARCH_ANALYSIS_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }

  const urlSources = [
    ...invalidUrlSources,
    ...(await mapLimit(urls, 3, (url) => fetchResearchUrlSource(url, force)))
  ];
  const manualSource = text
    ? [
        {
          type: "manual",
          url: "",
          title: "手动粘贴资料",
          status: "ok",
          reason: "",
          sourceKind: "手动正文",
          impactScore: null,
          impactReasons: [],
          charCount: text.length,
          textSample: trimResearchText(text)
        }
      ]
    : [];
  const focusedDiscovery = Boolean(focus);
  const discoveryResultLimit = focusedDiscovery
    ? RESEARCH_DISCOVERY_RESULT_LIMIT
    : Math.min(RESEARCH_DISCOVERY_RESULT_LIMIT, 12);
  const discoveryFetchLimit = focusedDiscovery
    ? RESEARCH_DISCOVERY_FETCH_LIMIT
    : Math.min(RESEARCH_DISCOVERY_FETCH_LIMIT, 4);
  const searchPayload = await fetchResearchSearchSources(focus, force, {
    autoDiscover,
    limit: autoDiscover ? discoveryResultLimit : 10,
    lookbackDays,
    timeWindow
  });
  const discoveredCandidates = autoDiscover
    ? searchPayload.sources
        .filter((source) => normalizeResearchUrl(source.url))
        .slice(0, discoveryFetchLimit)
    : [];
  const discoveredUrlSources = autoDiscover
    ? await mapLimit(discoveredCandidates, 3, (source) =>
        fetchResearchUrlSource(source.url, force, {
          type: "discovered-url",
          sourceKind: "自动发现正文",
          title: source.title,
          impactScore: source.impactScore,
          impactReasons: source.impactReasons
        })
      )
    : [];
  const sources = [...urlSources, ...discoveredUrlSources, ...manualSource, ...searchPayload.sources];
  const usableSources = sources.filter((source) => source.textSample && ["ok", "partial"].includes(source.status));
  const generatedAt = new Date().toISOString();
  if (!usableSources.length) {
    return {
      status: "error",
      provider: ANALYSIS_PROVIDER,
      generatedAt,
      inputHash,
      autoDiscover,
      sources,
      searches: searchPayload.searches || [],
      message: autoDiscover
        ? "自动搜索没有找到可分析的正文或摘要。可以输入研究主题缩小范围，或补充公告、财报、IR、券商数据、行业数据、政策新闻或研报链接/正文。"
        : "没有可分析的正文或搜索摘要。可以换公告、财报、IR、券商数据、行业数据、政策新闻或研报链接，或把正文粘贴到输入框。"
    };
  }

  const context = buildResearchAnalysisContext({ urls, text, focus, autoDiscover, lookbackDays, timeWindow }, sources, searchPayload.searches);
  const providerResult = await callConfiguredResearchAnalysisProvider(context);
  if (providerResult.disabled) {
    return {
      status: "disabled",
      provider: ANALYSIS_PROVIDER,
      generatedAt,
      inputHash,
      autoDiscover,
      sources,
      searches: searchPayload.searches || [],
      message: providerResult.message,
      setup: providerResult.setup
    };
  }

  const payload = {
    status: "ok",
    provider: providerResult.provider,
    model: providerResult.model,
    generatedAt,
    inputHash,
    focus,
    autoDiscover,
    lookbackDays,
    timeWindow,
    sourceCount: sources.length,
    usableSourceCount: usableSources.length,
    discoveredSourceCount: discoveredUrlSources.length,
    discoveryNote: autoDiscover
      ? "系统按来源权威、近期性、专业/数据特征、搜索排序和主题命中度自动发现公告、财报、券商数据、行业数据、政策新闻和研报等资料；真实阅读量通常不可得。"
      : "",
    sources,
    searches: searchPayload.searches || [],
    analysis: providerResult.analysis,
    cache: "fresh"
  };
  await writeCache(cacheName, payload);
  return payload;
}

module.exports = {
  getResearchAnalysis
};
