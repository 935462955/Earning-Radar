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
const { fetchTargetedWebSupplement } = require("../analysis/externalWeb");
const { buildFinancialAnalysisGapPlan } = require("./analysisGaps");
const { getFinancials } = require("./service");

const FINANCIAL_ANALYSIS_GAP_ROUNDS = Math.max(
  0,
  Math.min(4, Number(process.env.FINANCIAL_ANALYSIS_GAP_ROUNDS || 2) || 0)
);

function analysisCacheIsComplete(cached) {
  return Boolean(
    cached &&
      cached.analysis &&
      cached.analysis.leaderValidation &&
      cached.analysis.gapReview &&
      Array.isArray(cached.gapRounds)
  );
}

function countFetchedDocuments(supplement = {}) {
  return (Array.isArray(supplement.documents) ? supplement.documents : []).filter((doc) => doc.status === "ok" && doc.textSample).length;
}

function countWebResults(supplement = {}) {
  return Array.isArray(supplement.webResults) ? supplement.webResults.length : 0;
}

function gapRoundSummary(round, supplement = {}) {
  return {
    ...round,
    supplementStatus: supplement.status || "missing",
    supplementSource: supplement.source || "",
    resultCount: countWebResults(supplement),
    documentCount: Array.isArray(supplement.documents) ? supplement.documents.length : 0,
    fetchedDocumentCount: countFetchedDocuments(supplement),
    failures: (Array.isArray(supplement.failures) ? supplement.failures : []).slice(0, 6)
  };
}

async function getFinancialLlmAnalysis(market, symbol, force = false, options = {}) {
  if (options.cacheOnly) {
    const cached = await readAnyFinancialAnalysisCache(market, symbol);
    return analysisCacheIsComplete(cached) ? cached : {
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
    if (analysisCacheIsComplete(cached)) {
      await writeCache(financialAnalysisLatestCacheName(market, symbol), cached);
      return { ...cached, cache: "hit", cacheMode: "exact" };
    }
    const legacyCacheName = financialAnalysisLegacyExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash);
    const legacyCached = await readCache(legacyCacheName, LLM_ANALYSIS_TTL);
    if (analysisCacheIsComplete(legacyCached)) {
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
  let finalProviderResult = providerResult;
  let finalAnalysis = providerResult.analysis;
  const gapRounds = [];
  const gapSupplements = [];
  const usedQueries = [];

  for (let index = 0; index < FINANCIAL_ANALYSIS_GAP_ROUNDS; index += 1) {
    const gapPlan = buildFinancialAnalysisGapPlan({
      financials,
      profile,
      analysis: finalAnalysis,
      structuralLeaderValidation: financials.leaderValidation,
      usedQueries
    });
    if (!gapPlan.shouldSearch) {
      if (gapPlan.remainingGaps.length) {
        gapRounds.push({
          round: index + 1,
          generatedAt: new Date().toISOString(),
          status: gapPlan.status,
          summary: gapPlan.summary,
          categories: gapPlan.categories,
          queries: [],
          remainingGaps: gapPlan.remainingGaps
        });
      }
      break;
    }
    usedQueries.push(...gapPlan.queries);
    const supplement = await fetchTargetedWebSupplement(gapPlan.queries, financials, profile, force, {
      documentLimit: index === 0 ? 6 : 4,
      resultLimit: index === 0 ? 16 : 12
    });
    const round = gapRoundSummary(
      {
        round: index + 1,
        generatedAt: new Date().toISOString(),
        status: gapPlan.status,
        summary: gapPlan.summary,
        categories: gapPlan.categories,
        queries: gapPlan.queries,
        remainingGaps: gapPlan.remainingGaps
      },
      supplement
    );
    gapRounds.push(round);
    gapSupplements.push(supplement);
    if (!countFetchedDocuments(supplement) && !countWebResults(supplement)) break;
    const supplementedContext = buildFinancialAnalysisContext(financials, {
      profile,
      externalContext,
      evidencePackage,
      gapReview: gapPlan,
      gapSupplements
    });
    const nextProviderResult = await callConfiguredFinancialAnalysisProvider(supplementedContext);
    if (nextProviderResult.disabled) break;
    finalProviderResult = nextProviderResult;
    finalAnalysis = nextProviderResult.analysis;
  }

  const payload = {
    status: "ok",
    provider: finalProviderResult.provider,
    model: finalProviderResult.model,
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
    gapRounds,
    gapReview: finalAnalysis?.gapReview || null,
    gapSupplementSummary: gapSupplements.map((supplement) => ({
      status: supplement.status || "",
      source: supplement.source || "",
      summary: supplement.summary || "",
      queries: supplement.queries || [],
      resultCount: countWebResults(supplement),
      documentCount: Array.isArray(supplement.documents) ? supplement.documents.length : 0,
      fetchedDocumentCount: countFetchedDocuments(supplement)
    })),
    analysis: finalAnalysis,
    cache: "fresh"
  };
  await writeCache(cacheName, payload);
  await writeCache(financialAnalysisLatestCacheName(market, symbol), payload);
  return payload;
}

module.exports = {
  getFinancialLlmAnalysis
};
