const { TEXT_TTL } = require("../../config/serviceSettings");
const { cachedPdfText } = require("../../clients/pdf");
const { findSignals, uniqueSignals } = require("../ranking/signals");
const { refreshAshareCompositeScore } = require("./valuation");

async function scanAsharePdfSignals(row, force = false, diagnostics = null, options = {}) {
  const url = row?.filing?.url || "";
  if (!url || !url.toLowerCase().endsWith(".pdf")) {
    diagnostics?.textDocsMissing?.push({
      symbol: row?.symbol || "",
      name: row?.name || "",
      reason: row?.sourceType === "forecast" ? "没有可扫描的 A股业绩预告 PDF" : "没有可扫描的 A股财报 PDF"
    });
    return [];
  }
  try {
    const text = await cachedPdfText(url, force, TEXT_TTL);
    if (!text) return [];
    return findSignals(
      text,
      {
        form: row.filing?.form || "A股财报",
        filingDate: row.filing?.filingDate || "",
        url
      },
      options.customKeywordRules || []
    );
  } catch (error) {
    diagnostics?.textScanFailures?.push({
      symbol: row?.symbol || "",
      name: row?.name || "",
      url,
      error: error.message
    });
    return [];
  }
}

function mergeTextSignalsIntoRankingRow(row, textSignals) {
  if (!textSignals.length) return row;
  const existingLabels = new Set((row.signals || []).map((signal) => signal.label));
  const appended = textSignals.filter((signal) => !existingLabels.has(signal.label));
  if (!appended.length) return row;
  row.signals = uniqueSignals([...(row.signals || []), ...appended]);
  const textSignalScore = appended.reduce((sum, signal) => sum + signal.score, 0);
  if (row.valuation) {
    row.baseScore = Math.min(100, Math.round(Number(row.baseScore || 0) + Math.min(35, textSignalScore)));
    refreshAshareCompositeScore(row);
  } else {
    row.score = Math.min(100, Math.round(row.score + Math.min(35, textSignalScore)));
  }
  row.highlight =
    row.highlight ||
    row.score >= 70 ||
    row.signals.length >= 2 ||
    row.signals.some((signal) =>
      ["产品供不应求", "供给偏紧", "需求旺盛", "产品价格中枢持续上涨", "行业高景气度上行"].includes(signal.label)
    );
  return row;
}

module.exports = {
  scanAsharePdfSignals,
  mergeTextSignalsIntoRankingRow
};
