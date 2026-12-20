const { getCalendarSymbolsForRange } = require("../calendar/us");
const {
  metricsFromFrames,
  accessionsFromMetrics,
  latestMetricFact
} = require("../us/frameMetrics");
const { sourceSet } = require("../../core/collections");
const { latestDate } = require("../../core/date");
const { emitProgress } = require("../../core/progress");
const { normalizeTicker } = require("../../core/symbols");
const { loadUniverse, loadTickerMap, resolveTickerQueries } = require("../universe");
const { scoreMetrics } = require("./scoring");
const { hasCurrentStructuredFacts } = require("./usCandidates");

async function buildUsRankingUniverse({ range, force, options, diagnostics, progress }) {
  emitProgress(progress, "universe", "读取静态股票池");
  const universe = await loadUniverse();
  emitProgress(progress, "calendar", `读取最近披露窗口 Nasdaq 日历：${range.start} 至 ${range.today}`);
  const calendarUniverse = await getCalendarSymbolsForRange(range, force, diagnostics, progress);
  emitProgress(progress, "ticker", "读取 SEC ticker/CIK 映射");
  const tickerMap = await loadTickerMap(force);
  const manualCompanies = resolveTickerQueries(tickerMap, options.focusCompanyQueries);
  diagnostics.manualCompanyMissing.push(...manualCompanies.missing);
  emitProgress(progress, "score", "合并股票池并计算增长评分", {
    staticSymbols: universe.symbols.length,
    calendarSymbols: calendarUniverse.length
  });

  const universeMap = new Map();
  for (const symbol of universe.symbols) {
    universeMap.set(symbol, { symbol, sources: ["static"], calendarDates: [] });
  }
  for (const item of calendarUniverse) {
    const existing = universeMap.get(item.symbol);
    if (existing) {
      existing.sources = sourceSet(...existing.sources, "calendar");
      existing.calendarDates = sourceSet(...existing.calendarDates, ...item.calendarDates);
      existing.calendarEvents = [...(existing.calendarEvents || []), ...(item.calendarEvents || [])];
      existing.calendarName = item.name;
    } else {
      universeMap.set(item.symbol, {
        symbol: item.symbol,
        sources: ["calendar"],
        calendarDates: item.calendarDates,
        calendarEvents: item.calendarEvents || [],
        calendarName: item.name
      });
    }
  }
  for (const company of manualCompanies.matches) {
    const symbol = normalizeTicker(company.ticker);
    const existing = universeMap.get(symbol);
    if (existing) {
      existing.sources = sourceSet(...existing.sources, "manual");
      existing.manualQueries = sourceSet(...(existing.manualQueries || []), ...(company.queries || []));
      existing.forced = true;
      existing.calendarName = existing.calendarName || company.name;
    } else {
      universeMap.set(symbol, {
        symbol,
        sources: ["manual"],
        calendarDates: [],
        calendarName: company.name,
        manualQueries: company.queries || [],
        forced: true
      });
    }
  }

  const universeItems = [...universeMap.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const symbols = universeItems.filter((item) => tickerMap.has(item.symbol)).map((item) => item.symbol);
  const missingSymbols = universeItems.filter((item) => !tickerMap.has(item.symbol));
  diagnostics.missingSymbols = missingSymbols.map((item) => ({
    symbol: item.symbol,
    name: item.calendarName || "",
    sources: item.sources,
    calendarDates: item.calendarDates,
    reason: "未在 SEC company_tickers_exchange.json 中匹配到 CIK"
  }));

  return {
    universe,
    calendarUniverse,
    tickerMap,
    manualCompanies,
    universeMap,
    universeItems,
    symbols,
    missingSymbols
  };
}

function scanUsFrameCandidates({ symbols, tickerMap, universeMap, frameMaps, secFrameInfo, options, diagnostics, progress }) {
  const candidates = [];
  const symbolsWithCurrentJsonFacts = new Set();
  let scannedForScore = 0;
  for (const symbol of symbols) {
    scannedForScore += 1;
    if (scannedForScore === 1 || scannedForScore % 500 === 0 || scannedForScore === symbols.length) {
      emitProgress(progress, "score", `计算财务增长评分 ${scannedForScore}/${symbols.length} 家`, {
        scanned: scannedForScore,
        total: symbols.length,
        candidates: candidates.length
      });
    }
    const company = tickerMap.get(symbol);
    const universeItem = universeMap.get(symbol);
    const forced = universeItem?.forced || false;
    const rawMetrics = metricsFromFrames(frameMaps, company.cik);
    const hasCurrentFacts = hasCurrentStructuredFacts(rawMetrics, options);
    if (hasCurrentFacts) symbolsWithCurrentJsonFacts.add(symbol);
    if (!hasCurrentFacts) {
      diagnostics.noCurrentFrameFacts.push({
        symbol,
        name: company.name,
        cik: company.cik,
        sources: universeItem?.sources || [],
        calendarDates: universeItem?.calendarDates || [],
        reason: `SEC frames 中没有 ${secFrameInfo.frame} 的当前营收、净利润或已启用自定义指标事实`
      });
      if (!forced) continue;
    }
    const metricScore = scoreMetrics(rawMetrics, options);
    if (metricScore.score <= 0) {
      const latestFact = latestMetricFact(rawMetrics);
      const disclosureDate = latestFact?.filed || latestDate(universeItem?.calendarDates) || "";
      diagnostics.noPositiveScore.push({
        symbol,
        name: company.name,
        cik: company.cik,
        sources: universeItem?.sources || [],
        calendarDates: universeItem?.calendarDates || [],
        filingDate: disclosureDate,
        filingDateSource: latestFact?.filed ? "sec-frame" : disclosureDate ? "calendar" : "",
        reportDate: latestFact?.end || "",
        frame: latestFact?.frame || secFrameInfo.frame,
        accessionNumber: latestFact?.accn || "",
        metricScore: metricScore.score,
        reason: forced
          ? "指定公司已强制展示；当前评分未触发营收/净利/利润率改善或自定义指标条件"
          : "已有当前期事实，但未触发营收/净利/利润率改善或自定义指标条件"
      });
      if (!forced) continue;
    }
    candidates.push({
      symbol,
      company,
      cik: company.cik,
      sources: universeItem?.sources || [],
      calendarDates: universeItem?.calendarDates || [],
      forced,
      manualQueries: universeItem?.manualQueries || [],
      rawMetrics,
      metricScore,
      accessions: accessionsFromMetrics(rawMetrics)
    });
  }

  return {
    candidates,
    symbolsWithCurrentJsonFacts
  };
}

module.exports = {
  buildUsRankingUniverse,
  scanUsFrameCandidates
};
