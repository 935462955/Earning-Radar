const path = require("node:path");
const fs = require("node:fs/promises");

const { CACHE_DIR } = require("../../config/runtime");
const { LLM_ANALYSIS_TTL } = require("../../config/serviceSettings");
const { readCache, writeCache } = require("../../core/cache");
const { normalizeTicker } = require("../../core/symbols");

function financialAnalysisCacheSymbol(symbol) {
  return normalizeTicker(symbol) || String(symbol || "").trim();
}

function financialAnalysisExactCacheName(provider, market, symbol, inputHash, mode = "validation") {
  return `llm-financial-analysis-v8-${mode}-${provider}-${market}-${financialAnalysisCacheSymbol(symbol)}-${inputHash}.json`;
}

function financialAnalysisLegacyExactCacheName(provider, market, symbol, inputHash) {
  return `llm-financial-analysis-v6-${provider}-${market}-${financialAnalysisCacheSymbol(symbol)}-${inputHash}.json`;
}

function financialAnalysisLatestCacheName(market, symbol, mode = "validation") {
  return `llm-financial-analysis-latest-v6-${mode}-${market}-${financialAnalysisCacheSymbol(symbol)}.json`;
}

async function readLatestFinancialAnalysisCache(market, symbol, mode = "validation") {
  const cached = await readCache(financialAnalysisLatestCacheName(market, symbol, mode), LLM_ANALYSIS_TTL);
  if (!cached) return null;
  return {
    ...cached,
    cache: "offline",
    cacheMode: "latest",
    offline: true
  };
}

async function readAnyFinancialAnalysisCache(market, symbol, mode = "validation") {
  const latest = await readLatestFinancialAnalysisCache(market, symbol, mode);
  if (latest) return latest;
  const cacheSymbol = financialAnalysisCacheSymbol(symbol);
  const token = `-${market}-${cacheSymbol}-`;
  try {
    const names = (await fs.readdir(CACHE_DIR)).filter(
      (name) =>
        new RegExp(`^llm-financial-analysis-v8-${mode}-`).test(name) &&
        name.includes(token) &&
        name.endsWith(".json")
    );
    let best = null;
    for (const name of names) {
      const cached = await readCache(name, LLM_ANALYSIS_TTL);
      if (!cached?.analysis) continue;
      const file = path.join(CACHE_DIR, name);
      const stat = await fs.stat(file);
      const time = Date.parse(cached.generatedAt || "") || stat.mtimeMs || 0;
      if (!best || time > best.time) best = { time, cached };
    }
    if (!best) return null;
    await writeCache(financialAnalysisLatestCacheName(market, symbol, mode), best.cached);
    return {
      ...best.cached,
      cache: "offline",
      cacheMode: "migrated-latest",
      offline: true
    };
  } catch {
    return null;
  }
}

module.exports = {
  financialAnalysisCacheSymbol,
  financialAnalysisExactCacheName,
  financialAnalysisLegacyExactCacheName,
  financialAnalysisLatestCacheName,
  readLatestFinancialAnalysisCache,
  readAnyFinancialAnalysisCache
};
