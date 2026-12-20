const test = require("node:test");
const assert = require("node:assert/strict");

const { isBrightRankingRow } = require("../src/features/ranking/candidates");
const { shouldScanEarningsReleaseCandidate } = require("../src/features/ranking/usFallbacks");
const { findSignals } = require("../src/features/ranking/signals");

function row(score, netIncome) {
  return {
    score,
    metrics: { netIncome: { current: { value: netIncome } } },
    signals: [],
    customFindings: []
  };
}

test("automatic rankings require both positive net income and the score threshold", () => {
  assert.equal(isBrightRankingRow(row(46, 6_399_000_000)), true);
  assert.equal(isBrightRankingRow(row(24, 8_748_000_000)), false);
  assert.equal(isBrightRankingRow({ ...row(24, 8_748_000_000), signals: [{ label: "需求旺盛" }] }), false);
  assert.equal(isBrightRankingRow(row(78, null)), false);
  assert.equal(isBrightRankingRow(row(78, -38_800_000)), false);
  assert.equal(isBrightRankingRow({ ...row(0, -1), forced: true }), true);
});

test("a recent calendar release is scanned even when stale structured facts exist", () => {
  const item = { symbol: "GS", sources: ["calendar"], calendarDates: ["2026-07-14"] };
  assert.equal(shouldScanEarningsReleaseCandidate(item, new Set(["GS"]), "2026-07-05"), true);
});

test("hypothetical risk language is not treated as a live supply-demand signal", () => {
  const signals = findSignals(
    "If demand exceeds our supply, we may be unable to meet customer demand and our business could be harmed.",
    { form: "10-K", filingDate: "2026-04-30", url: "https://example.test/filing" }
  );
  assert.equal(signals.length, 0);
});

test("annual-report leadership statements become evidence-backed ranking signals", () => {
  const doc = { form: "A股年报", filingDate: "2026-04-30", url: "https://example.test/annual-report.pdf" };
  const signals = findSignals(
    "3、公司行业地位 公司是全球领先的动力电池和储能电池企业。公司储能电池出货量位列全球第一。",
    doc
  );
  const leadership = signals.find((signal) => signal.label === "行业龙头/全球领先");

  assert.ok(leadership);
  assert.equal(leadership.hits[0].form, "A股年报");
  assert.equal(leadership.hits[0].url, doc.url);
  assert.match(leadership.hits[0].context, /全球领先/);
  assert.ok(leadership.hits.some((hit) => /出货量位列全球第一/.test(hit.context)));
});

test("English filing leadership statements are detected", () => {
  const signals = findSignals(
    "We remain a global leader in advanced semiconductor manufacturing solutions.",
    { form: "10-K", filingDate: "2026-02-20", url: "https://example.test/10-k" }
  );

  assert.ok(signals.some((signal) => signal.label === "行业龙头/全球领先"));
});

test("world-first and largest-company wording counts as leadership evidence", () => {
  const doc = { form: "年报", filingDate: "2026-04-30", url: "https://example.test/annual-report.pdf" };

  assert.ok(findSignals("本公司是世界第一的专业设备供应商。", doc).some((signal) => signal.label === "行业龙头/全球领先"));
  assert.ok(findSignals("发行人为国内最大的工业软件服务商之一。", doc).some((signal) => signal.label === "行业龙头/全球领先"));
});

test("leadership ambitions are not presented as achieved leadership evidence", () => {
  const doc = { form: "A股年报", filingDate: "2026-04-30", url: "https://example.test/annual-report.pdf" };
  const chinese = findSignals("公司力争成为全球领先的储能解决方案企业。", doc);
  const english = findSignals("We aspire to be a global leader in energy storage.", doc);

  assert.equal(chinese.some((signal) => signal.label === "行业龙头/全球领先"), false);
  assert.equal(english.some((signal) => signal.label === "行业龙头/全球领先"), false);
});
