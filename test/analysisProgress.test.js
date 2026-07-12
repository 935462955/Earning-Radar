const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createAnalysisProgressTracker,
  createStoredAnalysisProgress,
  getStoredAnalysisProgress
} = require("../src/features/financials/analysisProgress");

test("progress tracker records individual step durations", async () => {
  let nowMs = 1000;
  const events = [];
  const tracker = createAnalysisProgressTracker((event) => events.push(event), () => nowMs);
  tracker.start("financial_data", "读取财务数据");
  nowMs += 1250;
  tracker.finish("financial_data", "读取财务数据完成", { periods: 12 });
  assert.equal(events[0].status, "running");
  assert.equal(events[1].status, "completed");
  assert.equal(events[1].durationMs, 1250);
  assert.equal(events[1].detail.periods, 12);
});

test("stored progress exposes running, completed and total elapsed time", () => {
  let nowMs = 5000;
  const run = createStoredAnalysisProgress(
    "us-MU-progress-test",
    { market: "us", symbol: "MU", force: true },
    () => nowMs
  );
  run.tracker.start("initial_model", "大模型首轮深度分析");
  nowMs += 3200;
  let snapshot = getStoredAnalysisProgress("us-MU-progress-test", () => nowMs);
  assert.equal(snapshot.status, "running");
  assert.equal(snapshot.currentStep.stage, "initial_model");
  assert.equal(snapshot.currentStep.durationMs, 3200);
  run.tracker.finish("initial_model", "大模型首轮深度分析完成");
  nowMs += 300;
  snapshot = run.complete({ provider: "codex" });
  assert.equal(snapshot.status, "completed");
  assert.equal(snapshot.elapsedMs, 3500);
  assert.equal(snapshot.steps[0].durationMs, 3200);
  assert.equal(snapshot.result.provider, "codex");
});

test("stored progress preserves live sub-step timing details", () => {
  let nowMs = 20000;
  const run = createStoredAnalysisProgress(
    "cn-000002-substep-progress-test",
    { market: "cn", symbol: "000002", force: true },
    () => nowMs
  );
  run.tracker.start("web_supplement_1", "第 1 轮联网补证");
  nowMs += 1200;
  run.tracker.info("web_supplement_1", "第 1 轮联网补证：第 2 步：去重并筛选相关结果", {
    phase: "filter",
    queries: 14,
    searchMs: 1200
  });
  let snapshot = getStoredAnalysisProgress("cn-000002-substep-progress-test", () => nowMs);
  assert.equal(snapshot.currentStep.message, "第 1 轮联网补证：第 2 步：去重并筛选相关结果");
  assert.equal(snapshot.currentStep.detail.searchMs, 1200);
  nowMs += 800;
  run.tracker.finish("web_supplement_1", "第 1 轮联网补证完成", {
    fetchMs: 800,
    slowSearches: [{ label: "query", durationMs: 700, count: 5 }]
  });
  snapshot = run.complete();
  assert.equal(snapshot.steps[0].detail.searchMs, 1200);
  assert.equal(snapshot.steps[0].detail.fetchMs, 800);
  assert.equal(snapshot.steps[0].detail.slowSearches[0].durationMs, 700);
});
