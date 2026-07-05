const { LLM_ANALYSIS_TTL } = require("../../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../../core/cache");
const {
  stableAnalysisInputForHash,
  buildFinancialAnalysisContext
} = require("../analysis/context");
const {
  financialAnalysisCacheSymbol,
  financialAnalysisExactCacheName,
  financialAnalysisLegacyExactCacheName,
  financialAnalysisLatestCacheName,
  readAnyFinancialAnalysisCache
} = require("../analysis/cache");
const {
  ANALYSIS_PROVIDER,
  callConfiguredFinancialAnalysisProvider
} = require("../analysis/providers");
const { buildAnalysisEvidencePackage } = require("../analysis/evidence");
const {
  getFinancialCompanyContext,
  externalAnalysisContext,
  supplementExternalAnalysisContext
} = require("../analysis/externalContext");
const { getFinancials } = require("./service");

async function getFinancialLlmAnalysis(market, symbol, force = false, options = {}) {
  if (options.cacheOnly) {
    const cached = await readAnyFinancialAnalysisCache(market, symbol);
    return cached || {
      status: "missing",
      market,
      symbol: financialAnalysisCacheSymbol(symbol),
      message: "这只股票还没有离线 AI 分析缓存"
    };
  }
  const financials = await getFinancials(market, symbol, false);
  const profile = await getFinancialCompanyContext(financials);
  const externalContext = await supplementExternalAnalysisContext(
    financials,
    profile,
    externalAnalysisContext(financials, profile),
    force
  );
  const evidencePackage = await buildAnalysisEvidencePackage(financials, profile, force, externalContext);
  const context = buildFinancialAnalysisContext(financials, {
    profile,
    externalContext,
    evidencePackage
  });
  const inputHash = hashKey(JSON.stringify(stableAnalysisInputForHash(context)));
  const cacheName = financialAnalysisExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash);
  if (!force) {
    const cached = await readCache(cacheName, LLM_ANALYSIS_TTL);
    if (cached) {
      await writeCache(financialAnalysisLatestCacheName(market, symbol), cached);
      return { ...cached, cache: "hit", cacheMode: "exact" };
    }
    const legacyCacheName = financialAnalysisLegacyExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash);
    const legacyCached = await readCache(legacyCacheName, LLM_ANALYSIS_TTL);
    if (legacyCached) {
      await writeCache(cacheName, legacyCached);
      await writeCache(financialAnalysisLatestCacheName(market, symbol), legacyCached);
      return { ...legacyCached, cache: "hit", cacheMode: "legacy-exact" };
    }
  }
  const providerResult = await callConfiguredFinancialAnalysisProvider(context);
  if (providerResult.disabled) {
    return {
      status: "disabled",
      provider: ANALYSIS_PROVIDER,
      generatedAt: new Date().toISOString(),
      message: providerResult.message,
      setup: providerResult.setup
    };
  }
  const payload = {
    status: "ok",
    provider: providerResult.provider,
    model: providerResult.model,
    generatedAt: new Date().toISOString(),
    inputHash,
    market,
    symbol: financials.symbol,
    name: financials.name,
    latestPeriod: context.latestPeriod,
    periodType: context.periodType,
    source: financials.source,
    accuracyNotes: financials.accuracyNotes || [],
    evidencePackage,
    analysis: providerResult.analysis,
    cache: "fresh"
  };
  await writeCache(cacheName, payload);
  await writeCache(financialAnalysisLatestCacheName(market, symbol), payload);
  return payload;
}

module.exports = {
  getFinancialLlmAnalysis
};
