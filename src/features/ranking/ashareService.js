const {
  RANKING_TTL,
  RANKING_DISCLOSURE_LOOKBACK_DAYS,
  RANKING_MIN_SCORE
} = require("../../config/serviceSettings");
const { fetchEastmoneyPaged } = require("../../clients/eastmoney");
const { readCache, writeCache } = require("../../core/cache");
const { ashareDate } = require("../../core/date");
const { emitProgress } = require("../../core/progress");
const { mapLimit } = require("../../core/async");
const { fetchAshareMarketSnapshot } = require("../ashare/market");
const { getNextAshareAppointmentMapForRows } = require("../ashare/appointments");
const { isAshareRow } = require("../ashare/filters");
const {
  fetchAshareForecastRowsForRange,
  attachAshareForecastNotices,
  fetchAsharePerformanceNoticeMap
} = require("../ashare/forecastData");
const {
  ashareRowSymbol,
  dedupeAshareActualRows,
  mergeAshareRankingCandidates,
  resolveAshareRowQueries
} = require("../ashare/rankingCandidates");
const {
  ashareRowToRanking,
  ashareForecastRowToRanking
} = require("../ashare/rankingRows");
const {
  scanAsharePdfSignals,
  mergeTextSignalsIntoRankingRow
} = require("../ashare/textSignals");
const { ashareForecastNetIncome } = require("../ashare/forecastMetrics");
const { applyAshareValuations } = require("../ashare/valuation");
const {
  buildAshareCashFlowLookups,
  ashareCashFlowMetricForRow,
  buildAshareNetIncomeQoqLookups,
  ashareNetIncomeQoqMetric
} = require("../ashare/quarterMetrics");
const {
  asharePeriodLabel,
  nextAshareReportInfo,
  ashareForecastNoticeDate,
  ashareDisclosureTiming,
  ashareForecastReportDate,
  ashareForecastGroupKey,
  isAshareForecastInDisclosureRange
} = require("../ashare/reporting");
const {
  ashareNoticeKey,
  fetchAshareReportNoticeMap
} = require("../ashare/reportNotices");
const { emptyNextEarnings } = require("../calendar/shared");
const { isBrightRankingRow } = require("./candidates");
const { selectDisplayRowsWithForced } = require("./selection");
const {
  parseRankingOptions,
  rankingOptionsFingerprint
} = require("./options");
const { recentDisclosureRange } = require("./ranges");
const { attachAnnouncementReactions } = require("./reactions");

const ASHARE_DATA_FILTER_VERSION = 23;

function compareAshareRankingRows(a, b) {
  const reportPeriodDiff = String(b?.filing?.reportDate || "").localeCompare(String(a?.filing?.reportDate || ""));
  if (reportPeriodDiff !== 0) return reportPeriodDiff;
  const scoreDiff = Number(b?.valuation?.rawScore ?? b?.score ?? 0) - Number(a?.valuation?.rawScore ?? a?.score ?? 0);
  if (scoreDiff !== 0) return scoreDiff;
  const filingDiff = String(b?.filing?.filingDate || "").localeCompare(String(a?.filing?.filingDate || ""));
  if (filingDiff !== 0) return filingDiff;
  return String(a?.symbol || "").localeCompare(String(b?.symbol || ""));
}

function sortAshareRankingRows(rows = []) {
  return [...rows].sort(compareAshareRankingRows);
}

function compareAshareRankingRowsByDisclosure(a, b, direction = "desc") {
  const filingDiff = String(a?.filing?.filingDate || "").localeCompare(String(b?.filing?.filingDate || ""));
  if (filingDiff !== 0) return direction === "asc" ? filingDiff : -filingDiff;
  return compareAshareRankingRows(a, b);
}

function ashareRankingSort(options = {}) {
  if (options.sortKey !== "filingDate") return compareAshareRankingRows;
  return (a, b) => compareAshareRankingRowsByDisclosure(a, b, options.sortDirection);
}

function sortAshareRankingRowsForOptions(rows = [], options = {}) {
  return [...rows].sort(ashareRankingSort(options));
}

async function getAshareRankings(force = false, options = parseRankingOptions(), progress = null) {
  const startedAt = Date.now();
  const range = recentDisclosureRange();
  const cacheName = `ashare-rankings-v${ASHARE_DATA_FILTER_VERSION}-${range.start}-${range.today}-${rankingOptionsFingerprint(options)}.json`;
  if (!force) {
    const cached = await readCache(cacheName, RANKING_TTL);
    if (cached) return { ...cached, cache: "hit" };
  }
  emitProgress(progress, "ashare-filings", `读取 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天已披露财报：${range.start} 至 ${range.today}`);
  const rawRows = (
    await fetchEastmoneyPaged(
      "RPT_LICO_FN_CPD",
      {
        sortColumns: "NOTICE_DATE,SECURITY_CODE",
        sortTypes: "-1,1",
        filter: `(NOTICE_DATE>='${range.start}')(NOTICE_DATE<='${range.today}')`
      },
      force
    )
  ).filter(isAshareRow);
  emitProgress(progress, "ashare-forecasts", `读取 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天业绩预告`);
  const forecastRowsRaw = await fetchAshareForecastRowsForRange(range, force);
  emitProgress(progress, "ashare-forecast-notices", `补齐 A股业绩预告真实公告时间：${forecastRowsRaw.length} 条`);
  const forecastNoticeResult = await attachAshareForecastNotices(forecastRowsRaw, force);
  const forecastRows = forecastNoticeResult.rows.filter((row) => isAshareForecastInDisclosureRange(row, range));
  const actualRows = dedupeAshareActualRows(rawRows);
  const mergedCandidates = mergeAshareRankingCandidates(actualRows, forecastRows);
  const rows = mergedCandidates.candidates.map((candidate) => candidate.row);
  const manualRows = resolveAshareRowQueries(rows, options.focusCompanyQueries);
  emitProgress(progress, "ashare-quotes", `读取 A股市值和行业数据：${rows.length} 家`);
  const marketSnapshot = await fetchAshareMarketSnapshot(force);
  const quoteMap = new Map(marketSnapshot.map((quote) => [quote.symbol, quote]));
  emitProgress(progress, "ashare-score", `计算 A股亮眼评分：正式财报 ${actualRows.length} 条，业绩预告 ${forecastRows.length} 条`);
  const cashFlowLookups = await buildAshareCashFlowLookups(actualRows, options, force);
  const netIncomeQoqLookups = await buildAshareNetIncomeQoqLookups(mergedCandidates.candidates, force);
  const forecastRowsUsed = mergedCandidates.candidates
    .filter((candidate) => candidate.type === "forecast")
    .map((candidate) => candidate.row);
  const allRanked = mergedCandidates.candidates.map((candidate) => {
      const row = candidate.row;
      const code = ashareRowSymbol(row);
      const manual = manualRows.matches.get(code);
      if (candidate.type === "forecast") {
        return ashareForecastRowToRanking(
          row,
          quoteMap.get(code),
          options,
          row._performanceNotice || null,
          {
            forced: Boolean(manual),
            manualQueries: manual?.queries || []
          },
          ashareNetIncomeQoqMetric(code, ashareForecastReportDate(row), ashareForecastNetIncome(row), netIncomeQoqLookups)
        );
      }
      return ashareRowToRanking(
        row,
        quoteMap.get(code),
        options,
        ashareCashFlowMetricForRow(row, cashFlowLookups),
        {
          forced: Boolean(manual),
          manualQueries: manual?.queries || []
        },
        ashareNetIncomeQoqMetric(
          code,
          ashareDate(row.REPORTDATE || row.REPORT_DATE),
          row.PARENT_NETPROFIT,
          netIncomeQoqLookups,
          row.SJLHZ
        )
      );
    });
  applyAshareValuations(allRanked, marketSnapshot);
  const selectionSort = (items) => sortAshareRankingRowsForOptions(items, options);
  allRanked.sort(ashareRankingSort(options));
  const rankingSelection = selectDisplayRowsWithForced(allRanked, {
    limit: options.analysisLimit,
    displayFn: isBrightRankingRow,
    sortFn: selectionSort
  });
  const positive = rankingSelection.displayRows;
  const rankedMap = rankingSelection.selectedMap;
  const ranked = rankingSelection.selected;
  emitProgress(progress, "next-earnings", `按报告期分组读取 A股下次财报日期：${ranked.length} 家`);
  const nextAppointments = await getNextAshareAppointmentMapForRows(ranked, force);
  for (const row of ranked) {
    const nextReportInfo =
      row.sourceType === "forecast"
        ? { date: row.filing.reportDate, label: asharePeriodLabel(row.filing.reportDate) }
        : nextAshareReportInfo(row.filing.reportDate);
    row.nextEarnings =
      nextAppointments.bySymbol[row.symbol] ||
      emptyNextEarnings(
        "东方财富预约披露时间",
        `${nextReportInfo.label}预约披露时间暂未公布`
      );
    if (!row.nextEarnings.reportDate) {
      row.nextEarnings.reportDate = nextReportInfo.date;
      row.nextEarnings.label = nextReportInfo.label;
    }
  }
  const actualRanked = ranked.filter((row) => row.sourceType !== "forecast");
  emitProgress(progress, "ashare-notices", `匹配 A股财报 PDF 公告：${actualRanked.length} 家`);
  const noticeMap = await fetchAshareReportNoticeMap(actualRanked, force);
  for (const row of ranked) {
    if (row.sourceType === "forecast") continue;
    const notice = noticeMap.get(ashareNoticeKey(row));
    if (!notice) continue;
    row.filing.url = notice.pdfUrl;
    row.filing.noticePageUrl = notice.noticePageUrl;
    row.filing.primaryDocument = notice.title;
    row.filing.accessionNumber = notice.artCode;
  }
  const rankedForecastInputs = ranked
    .filter((row) => row.sourceType === "forecast")
    .map((row) => ({
      SECURITY_CODE: row.symbol,
      SECURITY_NAME_ABBR: row.name,
      SECUCODE: row.filing?.accessionNumber || `${row.symbol}.SZ`,
      NOTICE_DATE: row.filing?.filingDate || "",
      REPORT_DATE: row.filing?.reportDate || ""
    }));
  const performanceNoticeMap = await fetchAsharePerformanceNoticeMap(rankedForecastInputs, force);
  for (const row of ranked) {
    if (row.sourceType !== "forecast") continue;
    const notice = performanceNoticeMap.get(
      ashareForecastGroupKey({
        SECURITY_CODE: row.symbol,
        NOTICE_DATE: row.filing?.filingDate || "",
        REPORT_DATE: row.filing?.reportDate || ""
      })
    );
    if (!notice) continue;
    const disclosureTiming = ashareDisclosureTiming(notice.displayTime || "");
    row.filing.filingDate = notice.displayDate || row.filing.filingDate;
    row.filing.actualPublishTime = notice.displayTime || row.filing.actualPublishTime || "";
    row.filing.disclosureTiming = disclosureTiming;
    row.filing.url = notice.pdfUrl || notice.noticePageUrl || row.filing.url;
    row.filing.noticePageUrl = notice.noticePageUrl || row.filing.noticePageUrl || "";
    row.filing.primaryDocument = notice.title || row.filing.primaryDocument;
  }
  const textDiagnostics = {
    textDocsMissing: [],
    textScanFailures: []
  };
  emitProgress(progress, "text", `解析 A股财报 PDF 景气度信号：${ranked.length} 家`);
  await mapLimit(ranked, 3, async (row) => {
    const textSignals = await scanAsharePdfSignals(row, force, textDiagnostics, options);
    mergeTextSignalsIntoRankingRow(row, textSignals);
  });
  ranked.sort(ashareRankingSort(options));
  await attachAnnouncementReactions(ranked, "cn", force, progress);
  const diagnostics = {
    version: 1,
    counts: {
      manualCompanyMissing: manualRows.missing.length,
      noPositiveScore: allRanked.length - positive.length,
      notEnrichedDueLimit: positive.filter((row) => !rankedMap.has(row.symbol) && !row.forced).length,
      marketDataMissing: rows.filter((row) => !quoteMap.has(ashareRowSymbol(row))).length,
      textDocsMissing: textDiagnostics.textDocsMissing.length,
      textScanFailures: textDiagnostics.textScanFailures.length,
      analysisCacheHits: 0,
      analysisCacheMisses: ranked.length,
      actualFilings: actualRows.length,
      forecastRows: forecastRows.length,
      forecastUsed: forecastRowsUsed.length,
      forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.length,
      valuationScored: allRanked.filter((row) => row.valuation?.status === "ok").length,
      valuationMissing: allRanked.filter((row) => row.valuation?.status !== "ok").length
    },
    manualCompanyMissing: manualRows.missing,
    textDocsMissing: textDiagnostics.textDocsMissing,
    textScanFailures: textDiagnostics.textScanFailures,
    forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.slice(0, 500).map((row) => ({
      symbol: row.SECURITY_CODE,
      name: row.SECURITY_NAME_ABBR || row.SECURITY_CODE,
      filingDate: ashareForecastNoticeDate(row),
      reportDate: ashareForecastReportDate(row),
      reason: "同公司同报告期已有正式财报，榜单使用正式财报覆盖业绩预告"
    })),
    marketDataMissing: rows
      .filter((row) => !quoteMap.has(ashareRowSymbol(row)))
      .slice(0, 500)
      .map((row) => ({
        symbol: row.SECURITY_CODE,
        name: row.SECURITY_NAME_ABBR || row.SECURITY_CODE,
        filingDate: ashareDate(row.NOTICE_DATE) || ashareForecastNoticeDate(row),
        reportDate: ashareDate(row.REPORTDATE || row.REPORT_DATE),
        reason: "东方财富估值数据未返回该公司，市值和行业可能缺失"
      })),
    noPositiveScore: allRanked
      .filter((row) => !isBrightRankingRow(row))
      .slice(0, 500)
      .map((row) => ({
        symbol: row.symbol,
        name: row.name,
        filingDate: row.filing.filingDate,
        reportDate: row.filing.reportDate,
        reason: row.forced
          ? "指定公司已强制展示；有财报数据但未触发亮眼条件"
          : `有财报数据，但分数低于亮眼阈值 ${RANKING_MIN_SCORE}，或未触发高景气/自定义条件`
      })),
    notEnrichedDueLimit: positive
      .filter((row) => !rankedMap.has(row.symbol) && !row.forced)
      .slice(0, 500)
      .map((row) => ({
        symbol: row.symbol,
        name: row.name,
        filingDate: row.filing.filingDate,
        reportDate: row.filing.reportDate,
        metricScore: row.baseScore ?? row.score,
        valuationAdjustment: row.valuation?.adjustment ?? 0,
        compositeScore: row.score,
        reason: `超过本次分析数量 ${options.analysisLimit}，未展示在榜单中`
      }))
  };
  const payload = {
    market: "cn",
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    range,
    reportingFrame: { label: range.label, frame: `recent-${range.start}-${range.today}` },
    analysisOptions: {
      analysisLimit: options.analysisLimit,
      reuseAnalysis: options.reuseAnalysis,
      order: options.sortKey === "filingDate"
        ? `filingDate${options.sortDirection === "asc" ? "Asc" : "Desc"}ThenReportPeriodThenCompositeScore`
        : "reportPeriodDescThenCompositeScoreThenFilingDate",
      disclosureLookbackDays: RANKING_DISCLOSURE_LOOKBACK_DAYS,
      minScore: RANKING_MIN_SCORE,
      method: "东方财富最近披露财报结构化数据 + 业绩预告兜底 + 基本面规则评分 + 分行业当前估值修正；同公司同报告期正式财报覆盖预告",
      usesLLM: false,
      includeCashFlow: options.includeCashFlow,
      cashFlowThresholdPct: options.cashFlowThresholdPct,
      customKeywordRules: options.customKeywordRules,
      focusCompanyQueries: options.focusCompanyQueries
    },
    source: {
      filings: "东方财富数据中心 RPT_LICO_FN_CPD + RPT_PUBLIC_OP_NEWPREDICT",
      text: "东方财富财报/业绩预告 PDF 正文；regex/string keyword matching，不调用大模型",
      universe: `东方财富 A股最近 ${RANKING_DISCLOSURE_LOOKBACK_DAYS} 天已披露财报和业绩预告数据`,
      valuation: "东方财富 RPT_VALUEANALYSIS_DET 最新交易日 PE_TTM、PB_MRQ、PS_TTM；按细分行业或估值模板计算当前横向分位，不含五年历史分位",
      nextEarnings: "东方财富 RPT_PUBLIC_BS_APPOIN 预约披露时间",
      priceReaction: "东方财富日 K 收盘价"
    },
    nextEarningsStats: nextAppointments.stats,
    totals: {
      configured: rows.length,
      scanned: rows.length,
      candidates: positive.length,
      analyzable: positive.length,
      selectedForAnalysis: ranked.length,
      enriched: ranked.length,
      ranked: ranked.length,
      forced: ranked.filter((row) => row.forced).length,
      actualFilings: actualRows.length,
      performanceForecasts: forecastRows.length,
      forecastUsed: forecastRowsUsed.length,
      forecastCoveredByReport: mergedCandidates.forecastCoveredByReport.length,
      diagnostics: diagnostics.counts
    },
    diagnostics,
    rows: ranked
  };
  await writeCache(cacheName, payload);
  return { ...payload, cache: "fresh" };
}

module.exports = {
  getAshareRankings,
  compareAshareRankingRows,
  sortAshareRankingRows,
  compareAshareRankingRowsByDisclosure,
  sortAshareRankingRowsForOptions
};
