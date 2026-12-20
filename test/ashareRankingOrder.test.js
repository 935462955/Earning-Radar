const test = require("node:test");
const assert = require("node:assert/strict");

const {
  compareAshareRankingRows,
  sortAshareRankingRows,
  sortAshareRankingRowsForOptions
} = require("../src/features/ranking/ashareService");
const { selectDisplayRowsWithForced } = require("../src/features/ranking/selection");

function rankingRow(symbol, reportDate, score, filingDate = "2026-07-15") {
  return {
    symbol,
    score,
    valuation: { rawScore: score },
    filing: { reportDate, filingDate }
  };
}

test("A股默认先按报告期倒序，再按同报告期综合分倒序", () => {
  const rows = [
    rankingRow("Q1-HIGH", "2026-03-31", 99),
    rankingRow("Q2-LOW", "2026-06-30", 40),
    rankingRow("Q2-HIGH", "2026-06-30", 80)
  ];

  assert.deepEqual(
    sortAshareRankingRows(rows).map((row) => row.symbol),
    ["Q2-HIGH", "Q2-LOW", "Q1-HIGH"]
  );
  assert.ok(compareAshareRankingRows(rows[1], rows[0]) < 0);
});

test("A股展示上限在报告期和分数排序之后截取", () => {
  const rows = sortAshareRankingRows([
    rankingRow("Q1-HIGH", "2026-03-31", 99),
    rankingRow("Q2-LOW", "2026-06-30", 40),
    rankingRow("Q2-HIGH", "2026-06-30", 80)
  ]);

  const selection = selectDisplayRowsWithForced(rows, {
    limit: 2,
    displayFn: () => true,
    sortFn: sortAshareRankingRows
  });

  assert.deepEqual(selection.selected.map((row) => row.symbol), ["Q2-HIGH", "Q2-LOW"]);
});

test("A股按财报披露时间选池时先对全量合格公司排序再截取", () => {
  const rows = sortAshareRankingRowsForOptions([
    rankingRow("OLD-HIGH", "2026-06-30", 99, "2026-07-13"),
    rankingRow("NEW-LOW", "2026-06-30", 31, "2026-07-16"),
    rankingRow("NEW-HIGH", "2026-06-30", 80, "2026-07-16")
  ], { sortKey: "filingDate", sortDirection: "desc" });

  const selection = selectDisplayRowsWithForced(rows, {
    limit: 2,
    displayFn: (row) => row.score >= 30,
    sortFn: (items) => sortAshareRankingRowsForOptions(items, {
      sortKey: "filingDate",
      sortDirection: "desc"
    })
  });

  assert.deepEqual(selection.selected.map((row) => row.symbol), ["NEW-HIGH", "NEW-LOW"]);
});
