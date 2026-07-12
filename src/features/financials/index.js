const { getFinancials } = require("./service");
const { getFinancialLlmAnalysis } = require("./analysisService");

async function getFinancialMinesweeperAnalysis(market, symbol, force = false) {
  const startedAtMs = Date.now();
  const financials = await getFinancials(market, symbol, force);
  const minesweeper = financials.minesweeperPrecheck || null;
  return {
    status: "ok",
    market,
    symbol: financials.symbol,
    name: financials.name,
    generatedAt: new Date().toISOString(),
    elapsedMs: Math.max(0, Date.now() - startedAtMs),
    latestPeriod: minesweeper?.latestPeriod || "",
    source: minesweeper?.source || "结构化财务数据预检 + /minesweeper 方法论",
    minesweeper
  };
}

module.exports = {
  getFinancials,
  getFinancialAnalysis: getFinancialLlmAnalysis,
  getFinancialMinesweeperAnalysis
};
