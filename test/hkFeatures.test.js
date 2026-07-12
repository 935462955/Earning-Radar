const test = require("node:test");
const assert = require("node:assert/strict");

const { parseHkBoardMeetings } = require("../src/features/calendar/hk");
const { hkScore, indicatorToRow } = require("../src/features/ranking/hkService");

test("parses HKEX board meeting rows and normalizes stock codes", () => {
  const html = `<table><tr>
    <td>12/08/2026</td><td></td><td>騰訊控股</td><td>&nbsp;&nbsp;700</td>
    <td>中期業績/股息</td><td>截至30/06/26止6個月</td>
  </tr></table>`;
  assert.deepEqual(parseHkBoardMeetings(html), [{
    date: "2026-08-12",
    symbol: "00700",
    name: "騰訊控股",
    purpose: "中期業績/股息",
    period: "截至30/06/26止6個月"
  }]);
});

test("HK ranking rows expose prosperity signals for the shared ranking UI", () => {
  const row = indicatorToRow(
    { symbol: "00700", name: "腾讯控股", marketCap: 1 },
    {
      REPORT_DATE: "2025-12-31",
      NOTICE_DATE: "2026-03-18",
      DATE_TYPE_CODE: "001",
      OPERATE_INCOME_YOY: 55,
      HOLDER_PROFIT_YOY: 80,
      ROE_AVG: 20,
      NET_PROFIT_RATIO: 25
    },
    null
  );
  assert.equal(row.filing.filingDate, "2026-03-18");
  assert.deepEqual(row.signals.map((signal) => signal.label), [
    "营收高增长",
    "净利高增长",
    "行业高景气度上行"
  ]);
});

test("HK ranking score rewards growth and profitability", () => {
  const strong = hkScore({
    OPERATE_INCOME_YOY: 30,
    HOLDER_PROFIT_YOY: 60,
    ROE_AVG: 22,
    NET_PROFIT_RATIO: 25
  });
  const weak = hkScore({
    OPERATE_INCOME_YOY: -5,
    HOLDER_PROFIT_YOY: -10,
    ROE_AVG: 4,
    NET_PROFIT_RATIO: 2
  });
  assert.ok(strong.score >= 70);
  assert.equal(weak.score, 0);
});
