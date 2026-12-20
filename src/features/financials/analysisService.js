const { LLM_ANALYSIS_TTL } = require("../../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../../core/cache");
const {
  stableAnalysisInputForHash,
  buildFinancialAnalysisContext,
  FINANCIAL_ANALYSIS_CONTRACT_VERSION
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
const { createAnalysisProgressTracker } = require("./analysisProgress");
const { getFinancials } = require("./service");

const FINANCIAL_ANALYSIS_GAP_ROUNDS = Math.max(
  0,
  Math.min(5, Number(process.env.FINANCIAL_ANALYSIS_GAP_ROUNDS || 1) || 0)
);
const FINANCIAL_ANALYSIS_GAP_QUERY_LIMIT = Math.max(
  8,
  Math.min(24, Number(process.env.FINANCIAL_ANALYSIS_GAP_QUERY_LIMIT || 14) || 14)
);

function analysisCacheIsComplete(cached, mode = "validation") {
  return Boolean(
    cached &&
      (cached.analysisMode === mode || (mode === "validation" && !cached.analysisMode)) &&
      cached.analysisContractVersion === FINANCIAL_ANALYSIS_CONTRACT_VERSION &&
      cached.analysis &&
      (mode === "analysis" || (
        cached.analysis.leaderValidation &&
        cached.analysis.leaderValidation.businessProfile &&
        cached.analysis.leaderValidation.keyCatalyst &&
        cached.analysis.leaderValidation.marketCeilingAnalysis &&
        cached.analysis.leaderValidation.supplyExpansion &&
        cached.analysis.gapReview &&
        Array.isArray(cached.gapRounds)
      ))
  );
}

function countFetchedDocuments(supplement = {}) {
  return (Array.isArray(supplement.documents) ? supplement.documents : []).filter((doc) => doc.status === "ok" && doc.textSample).length;
}

function countWebResults(supplement = {}) {
  return Array.isArray(supplement.webResults) ? supplement.webResults.length : 0;
}

function compactProgressText(value, maxLength = 120) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function uniqueProgressItems(items = [], limit = 8, maxLength = 120) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const text = compactProgressText(item, maxLength);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

function externalContextSections(context = {}) {
  const external = context.externalContext || {};
  return [
    external.macroPolicy,
    external.industryView,
    external.companyOverride,
    external.webSupplement?.macroPolicy,
    external.webSupplement?.industryView,
    external.webSupplement?.companyOverride,
    external.webSupplement?.structuredIndustryView,
    ...(Array.isArray(context.gapSupplements) ? context.gapSupplements : [])
  ].filter(Boolean);
}

function countRiskExcerpts(evidencePackage = {}) {
  return (Array.isArray(evidencePackage.documents) ? evidencePackage.documents : [])
    .reduce((total, doc) => total + (Array.isArray(doc.riskExcerpts) ? doc.riskExcerpts.length : 0), 0);
}

function countExternalDocuments(context = {}) {
  return externalContextSections(context)
    .reduce((total, section) => total + (Array.isArray(section.documents) ? section.documents.length : 0), 0);
}

function buildModelProgressDetail(context = {}, extra = {}) {
  const evidenceDocuments = Array.isArray(context.evidencePackage?.documents)
    ? context.evidencePackage.documents
    : [];
  const periodCount = Array.isArray(context.periods) ? context.periods.length : 0;
  const annualReferenceCount = Array.isArray(context.annualReference) ? context.annualReference.length : 0;
  const sections = externalContextSections(context);
  const sectionQueries = sections.flatMap((section) => Array.isArray(section.queries) ? section.queries : []);
  const sectionDocuments = sections.flatMap((section) => Array.isArray(section.documents) ? section.documents : []);
  const gapQueries = Array.isArray(context.gapReview?.queries) ? context.gapReview.queries : [];
  const nextQueries = Array.isArray(context.gapReview?.nextQueries) ? context.gapReview.nextQueries : [];
  const gapChecks = Array.isArray(context.gapReview?.checksToSupplement)
    ? context.gapReview.checksToSupplement.map((item) => `${item.label || item.key || ""} ${Array.isArray(item.gaps) ? item.gaps.join(" ") : ""}`)
    : [];
  const industryInstructions = Array.isArray(context.industryResearchPlan?.researchInstructions)
    ? context.industryResearchPlan.researchInstructions
    : [];

  return {
    provider: extra.provider || ANALYSIS_PROVIDER,
    model: extra.model || "",
    modelStage: extra.modelStage || "首轮分析",
    modelToolMode: ANALYSIS_PROVIDER === "codex"
      ? "Codex CLI exec · 只读沙箱 · 联网研究 · 一次性返回"
      : "OpenAI Responses API · 一次性返回",
    modelToolVisibility: ANALYSIS_PROVIDER === "codex"
      ? "当前 Codex CLI 接入不是事件流，页面展示的是发送给模型的上下文、指令和检索提示；模型内部真实工具调用无法逐条实时读取。"
      : "当前 OpenAI 接入是一次性 JSON 返回，页面展示的是发送给模型的上下文、指令和检索提示；内部推理细节不会暴露。",
    modelInput: {
      periods: periodCount,
      annualReference: annualReferenceCount,
      evidenceDocuments: evidenceDocuments.length,
      externalDocuments: countExternalDocuments(context),
      riskExcerpts: countRiskExcerpts(context.evidencePackage),
      gapSupplementRounds: Array.isArray(context.gapSupplements) ? context.gapSupplements.length : 0
    },
    modelFocus: uniqueProgressItems([
      "财务数据：收入、利润、现金流、资产负债、应收、存货、合同负债",
      "隐藏风险：利润和经营现金流背离、应收/存货异常、毛利率压力、减值、客户集中",
      "商业质量：主营产品/服务、收入贡献、客户、赚钱方式和利润公式",
      "关键催化：未来2-3年最重要的新产品/新市场/新技术及商业化阶段",
      "赛道天花板：围绕核心产品定义最窄市场，估算 TAM/SAM、渗透率、份额",
      "供需瓶颈：审批/建设/认证/爬坡到有效供给周期，区分名义产能和有效供给",
      "七项验证：业绩、新品、天花板、供需、测算、管理层、机构/筹码",
      ...industryInstructions
    ], 10, 160),
    modelSearchHints: uniqueProgressItems([
      ...sectionQueries,
      ...gapQueries,
      ...nextQueries,
      ...gapChecks
    ], 10, 160),
    modelEvidenceTitles: uniqueProgressItems([
      ...evidenceDocuments.map((doc) => doc.title || doc.type || doc.url),
      ...sectionDocuments.map((doc) => doc.title || doc.searchTitle || doc.url)
    ], 8, 140),
    ...extra
  };
}

async function runProgressStep(progress, stage, message, task, detail = null, startDetail = null) {
  progress.start(stage, message, startDetail || {});
  try {
    const result = await task();
    const completedDetail = typeof detail === "function" ? detail(result) : detail || {};
    progress.finish(stage, `${message}完成`, completedDetail);
    return result;
  } catch (error) {
    progress.fail(stage, error);
    throw error;
  }
}

function gapRoundSummary(round, supplement = {}) {
  return {
    ...round,
    supplementStatus: supplement.status || "missing",
    supplementSource: supplement.source || "",
    resultCount: countWebResults(supplement),
    documentCount: Array.isArray(supplement.documents) ? supplement.documents.length : 0,
    fetchedDocumentCount: countFetchedDocuments(supplement),
    timing: supplement.timing || null,
    checksToSupplement: Array.isArray(round.checksToSupplement) ? round.checksToSupplement : [],
    failures: (Array.isArray(supplement.failures) ? supplement.failures : []).slice(0, 6)
  };
}

function supplementTimingDetail(result = {}) {
  const timing = result.timing || {};
  return {
    queries: Array.isArray(result.queries) ? result.queries.length : 0,
    results: countWebResults(result),
    documents: countFetchedDocuments(result),
    searchMs: timing.searchMs || 0,
    fetchMs: timing.fetchMs || 0,
    filterMs: (timing.dedupeMs || 0) + (timing.filterMs || 0),
    rawResults: timing.rawResultCount || 0,
    failedSearches: timing.failedSearchCount || 0,
    failedDocuments: timing.failedDocumentCount || 0,
    slowSearches: timing.slowSearches || [],
    slowDocuments: timing.slowDocuments || []
  };
}

async function getFinancialLlmAnalysis(market, symbol, force = false, options = {}) {
  const analysisMode = options.mode === "analysis" ? "analysis" : "validation";
  if (options.cacheOnly) {
    const cached = await readAnyFinancialAnalysisCache(market, symbol, analysisMode);
    return analysisCacheIsComplete(cached, analysisMode) ? cached : {
      status: "missing",
      analysisMode,
      market,
      symbol: financialAnalysisCacheSymbol(symbol),
      message: "这只股票还没有离线 AI 分析缓存"
    };
  }
  const progress = options.progressTracker || createAnalysisProgressTracker();
  const financials = await runProgressStep(
    progress,
    "financial_data",
    "读取结构化财务数据",
    () => getFinancials(market, symbol, false),
    (result) => ({ periods: (result.quarterly || result.annual || []).length, source: result.source || "" })
  );
  const profile = await runProgressStep(
    progress,
    "company_profile",
    "识别公司主营与行业",
    () => getFinancialCompanyContext(financials),
    (result) => ({ industry: result.industry || "", sector: result.sector || "" })
  );
  const externalContext = await runProgressStep(
    progress,
    "external_context",
    "联网补充宏观、行业和竞争资料",
    () => supplementExternalAnalysisContext(
      financials,
      profile,
      externalAnalysisContext(financials, profile),
      force
    )
  );
  const evidencePackage = await runProgressStep(
    progress,
    "evidence_package",
    "抓取并整理财报、公告与风险摘录",
    () => buildAnalysisEvidencePackage(financials, profile, force, externalContext),
    (result) => ({
      documents: Array.isArray(result.documents) ? result.documents.length : 0,
      coverage: Array.isArray(result.coverage) ? result.coverage.length : 0
    })
  );
  progress.start("analysis_context", "构建行业适配分析上下文");
  const context = buildFinancialAnalysisContext(financials, { profile, externalContext, evidencePackage });
  const stableInput = stableAnalysisInputForHash(context);
  const baseInputHash = hashKey(JSON.stringify(stableInput));
  const inputHash = hashKey(JSON.stringify({
    analysisMode,
    input: stableInput
  }));
  progress.finish("analysis_context", "构建行业适配分析上下文完成", {
    adapter: context.industryResearchPlan?.classification?.primaryIndustry || ""
  });
  const cacheName = financialAnalysisExactCacheName(ANALYSIS_PROVIDER, market, symbol, inputHash, analysisMode);
  if (!force) {
    progress.start("cache_lookup", "检查可复用分析缓存");
    const cached = await readCache(cacheName, LLM_ANALYSIS_TTL);
    if (analysisCacheIsComplete(cached, analysisMode)) {
      await writeCache(financialAnalysisLatestCacheName(market, symbol, analysisMode), cached);
      progress.finish("cache_lookup", "命中完整分析缓存", { hit: true, mode: "exact" });
      return { ...cached, cache: "hit", cacheMode: "exact" };
    }
    if (analysisMode === "validation") {
      const legacyCacheName = financialAnalysisLegacyExactCacheName(ANALYSIS_PROVIDER, market, symbol, baseInputHash);
      const legacyCached = await readCache(legacyCacheName, LLM_ANALYSIS_TTL);
      if (analysisCacheIsComplete(legacyCached, analysisMode)) {
        const migrated = { ...legacyCached, analysisMode };
        await writeCache(cacheName, migrated);
        await writeCache(financialAnalysisLatestCacheName(market, symbol, analysisMode), migrated);
        progress.finish("cache_lookup", "命中兼容分析缓存", { hit: true, mode: "legacy-exact" });
        return { ...migrated, cache: "hit", cacheMode: "legacy-exact" };
      }
    }
    progress.finish("cache_lookup", "未命中完整分析缓存", { hit: false });
  }
  const providerResult = await runProgressStep(
    progress,
    "initial_model",
    "大模型首轮深度分析",
    () => callConfiguredFinancialAnalysisProvider(context),
    (result) => ({
      provider: result.provider || ANALYSIS_PROVIDER,
      model: result.model || ""
    }),
    buildModelProgressDetail(context, { modelStage: "首轮分析" })
  );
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
  const usedSupplementDocuments = new Set();

  const gapRoundLimit = analysisMode === "validation" ? FINANCIAL_ANALYSIS_GAP_ROUNDS : 0;
  for (let index = 0; index < gapRoundLimit; index += 1) {
    const roundNumber = index + 1;
    const planStage = `gap_plan_${roundNumber}`;
    progress.start(planStage, `第 ${roundNumber} 轮检查证据缺口`);
    const gapPlan = buildFinancialAnalysisGapPlan({
      financials,
      profile,
      analysis: finalAnalysis,
      structuralLeaderValidation: financials.leaderValidation,
      usedQueries,
      queryLimit: FINANCIAL_ANALYSIS_GAP_QUERY_LIMIT
    });
    progress.finish(planStage, `第 ${roundNumber} 轮证据缺口检查完成`, {
      shouldSearch: gapPlan.shouldSearch,
      queries: gapPlan.queries.length,
      gaps: gapPlan.remainingGaps.length
    });
    if (!gapPlan.shouldSearch) {
      if (gapPlan.remainingGaps.length) {
        gapRounds.push({
          round: index + 1,
          generatedAt: new Date().toISOString(),
          status: gapPlan.status,
          summary: gapPlan.summary,
          categories: gapPlan.categories,
          checksToSupplement: gapPlan.checksToSupplement || [],
          queries: [],
          remainingGaps: gapPlan.remainingGaps
        });
      }
      break;
    }
    usedQueries.push(...gapPlan.queries);
    const supplement = await runProgressStep(
      progress,
      `web_supplement_${roundNumber}`,
      `第 ${roundNumber} 轮联网补证（${gapPlan.queries.length} 条查询）`,
      () => fetchTargetedWebSupplement(gapPlan.queries, financials, profile, force, {
        gapPlan,
        queryLimit: FINANCIAL_ANALYSIS_GAP_QUERY_LIMIT,
        documentLimit: index === 0 ? 8 : 6,
        resultLimit: index === 0 ? 20 : 16,
        progress: (message, detail = {}) => progress.info(`web_supplement_${roundNumber}`, `第 ${roundNumber} 轮联网补证：${message}`, detail)
      }),
      supplementTimingDetail
    );
    const round = gapRoundSummary(
      {
        round: index + 1,
        generatedAt: new Date().toISOString(),
        status: gapPlan.status,
        summary: gapPlan.summary,
        categories: gapPlan.categories,
        checksToSupplement: gapPlan.checksToSupplement || [],
        queries: gapPlan.queries,
        remainingGaps: gapPlan.remainingGaps
      },
      supplement
    );
    gapRounds.push(round);
    gapSupplements.push(supplement);
    const newDocuments = (Array.isArray(supplement.documents) ? supplement.documents : [])
      .filter((doc) => doc.status === "ok" && doc.textSample)
      .filter((doc) => {
        const key = doc.url || `${doc.title || doc.searchTitle || ""}:${doc.textSample.slice(0, 120)}`;
        if (usedSupplementDocuments.has(key)) return false;
        usedSupplementDocuments.add(key);
        return true;
      });
    const canUseModelWebRescue = ANALYSIS_PROVIDER === "codex";
    round.reanalysisMode = newDocuments.length
      ? "服务端正文 + Codex 复核"
      : canUseModelWebRescue
        ? "Codex 直接联网补证"
        : "无可靠正文，未重新分析";
    if (!newDocuments.length && !canUseModelWebRescue) {
      const skipStage = `model_reanalysis_${roundNumber}`;
      progress.start(skipStage, `第 ${roundNumber} 轮无需重新调用模型`);
      progress.finish(skipStage, `第 ${roundNumber} 轮跳过模型：没有新的可靠正文证据`, {
        skipped: true,
        searchResults: countWebResults(supplement)
      });
      break;
    }
    const supplementedContext = buildFinancialAnalysisContext(financials, {
      profile,
      externalContext,
      evidencePackage,
      gapReview: gapPlan,
      gapSupplements
    });
    const nextProviderResult = await runProgressStep(
      progress,
      `model_reanalysis_${roundNumber}`,
      newDocuments.length
        ? `第 ${roundNumber} 轮补证后重新分析（新增正文 ${newDocuments.length} 个）`
        : `第 ${roundNumber} 轮 Codex 联网兜底补证（抓取器未取得正文）`,
      () => callConfiguredFinancialAnalysisProvider(supplementedContext),
      (result) => ({
        provider: result.provider || ANALYSIS_PROVIDER,
        model: result.model || "",
        newDocuments: newDocuments.length,
        researchMode: newDocuments.length ? "服务端正文 + Codex 复核" : "Codex 直接联网补证"
      }),
      buildModelProgressDetail(supplementedContext, {
        modelStage: `第 ${roundNumber} 轮补证后重新分析`,
        newDocuments: newDocuments.length,
        researchMode: newDocuments.length ? "服务端正文 + Codex 复核" : "Codex 直接联网补证",
        modelSearchRequired: true
      })
    );
    if (nextProviderResult.disabled) break;
    finalProviderResult = nextProviderResult;
    finalAnalysis = nextProviderResult.analysis;
  }

  const payload = {
    analysisContractVersion: FINANCIAL_ANALYSIS_CONTRACT_VERSION,
    analysisMode,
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
      fetchedDocumentCount: countFetchedDocuments(supplement),
      timing: supplement.timing || null
    })),
    analysis: finalAnalysis,
    cache: "fresh"
  };
  await runProgressStep(progress, "cache_write", "写入分析缓存", async () => {
    await writeCache(cacheName, payload);
    await writeCache(financialAnalysisLatestCacheName(market, symbol, analysisMode), payload);
  });
  return payload;
}

module.exports = {
  getFinancialLlmAnalysis
};
