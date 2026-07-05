function rankingRowFilingDate(row) {
  return String(row?.filing?.filingDate || "");
}

function rankingRowScore(row) {
  const score = Number(row?.score || 0);
  return Number.isFinite(score) ? score : 0;
}

function rankingRowSymbol(row) {
  return String(row?.symbol || "");
}

function compareRankingRows(a, b) {
  const filingDiff = rankingRowFilingDate(b).localeCompare(rankingRowFilingDate(a));
  if (filingDiff !== 0) return filingDiff;
  const scoreDiff = rankingRowScore(b) - rankingRowScore(a);
  if (scoreDiff !== 0) return scoreDiff;
  return rankingRowSymbol(a).localeCompare(rankingRowSymbol(b));
}

function sortRankingRows(rows = []) {
  return [...rows].sort(compareRankingRows);
}

module.exports = {
  compareRankingRows,
  sortRankingRows
};
