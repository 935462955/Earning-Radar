function createAnalysisProgressTracker(progress = null, now = Date.now) {
  const startedAtMs = now();
  const active = new Map();
  const steps = [];
  let currentStage = "";

  function emit(event) {
    if (typeof progress !== "function") return;
    progress({
      ...event,
      elapsedMs: Math.max(0, now() - startedAtMs),
      at: new Date(now()).toISOString()
    });
  }

  function start(stage, message, detail = {}) {
    const step = {
      stage,
      message,
      status: "running",
      startedAtMs: now(),
      detail
    };
    active.set(stage, step);
    currentStage = stage;
    emit({ stage, message, status: "running", detail });
    return step;
  }

  function finish(stage, message, detail = {}) {
    const running = active.get(stage) || {
      stage,
      message,
      startedAtMs: now(),
      detail: {}
    };
    const finishedAtMs = now();
    const completed = {
      stage,
      message: message || running.message,
      status: "completed",
      durationMs: Math.max(0, finishedAtMs - running.startedAtMs),
      startedAt: new Date(running.startedAtMs).toISOString(),
      finishedAt: new Date(finishedAtMs).toISOString(),
      detail: { ...(running.detail || {}), ...detail }
    };
    active.delete(stage);
    steps.push(completed);
    if (currentStage === stage) currentStage = "";
    emit(completed);
    return completed;
  }

  function fail(stage, error, detail = {}) {
    const running = active.get(stage) || {
      stage,
      message: stage,
      startedAtMs: now(),
      detail: {}
    };
    const finishedAtMs = now();
    const failed = {
      stage,
      message: `${running.message}失败：${error?.message || error || "未知错误"}`,
      status: "failed",
      durationMs: Math.max(0, finishedAtMs - running.startedAtMs),
      startedAt: new Date(running.startedAtMs).toISOString(),
      finishedAt: new Date(finishedAtMs).toISOString(),
      detail: { ...(running.detail || {}), ...detail }
    };
    active.delete(stage);
    steps.push(failed);
    if (currentStage === stage) currentStage = "";
    emit(failed);
    return failed;
  }

  async function run(stage, message, task, detail = {}) {
    start(stage, message, detail);
    try {
      const result = await task();
      finish(stage, `${message}完成`);
      return result;
    } catch (error) {
      fail(stage, error);
      throw error;
    }
  }

  function info(stage, message, detail = {}) {
    currentStage = stage || currentStage;
    if (stage && active.has(stage)) {
      const running = active.get(stage);
      active.set(stage, {
        ...running,
        message: message || running.message,
        detail: { ...(running.detail || {}), ...detail }
      });
    }
    emit({ stage, message, status: "info", detail });
  }

  function snapshot() {
    return {
      startedAt: new Date(startedAtMs).toISOString(),
      totalMs: Math.max(0, now() - startedAtMs),
      currentStage,
      steps: steps.slice()
    };
  }

  return {
    start,
    finish,
    fail,
    run,
    info,
    snapshot
  };
}

const ANALYSIS_PROGRESS_TTL_MS = 60 * 60 * 1000;
const ANALYSIS_PROGRESS_MAX_RUNS = 100;
const analysisProgressRuns = new Map();

function cleanRequestId(value) {
  return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
}

function cleanupAnalysisProgressRuns(now = Date.now()) {
  for (const [requestId, run] of analysisProgressRuns.entries()) {
    if (now - run.updatedAtMs > ANALYSIS_PROGRESS_TTL_MS) analysisProgressRuns.delete(requestId);
  }
  if (analysisProgressRuns.size <= ANALYSIS_PROGRESS_MAX_RUNS) return;
  const oldest = [...analysisProgressRuns.entries()]
    .sort((a, b) => a[1].updatedAtMs - b[1].updatedAtMs)
    .slice(0, analysisProgressRuns.size - ANALYSIS_PROGRESS_MAX_RUNS);
  for (const [requestId] of oldest) analysisProgressRuns.delete(requestId);
}

function progressRunSnapshot(run, now = Date.now()) {
  if (!run) return null;
  const elapsedMs = Math.max(0, (run.finishedAtMs || now) - run.startedAtMs);
  const currentStep = run.currentStep
    ? {
        ...run.currentStep,
        durationMs: Math.max(0, now - run.currentStep.startedAtMs)
      }
    : null;
  return {
    requestId: run.requestId,
    status: run.status,
    market: run.market,
    symbol: run.symbol,
    force: run.force,
    startedAt: new Date(run.startedAtMs).toISOString(),
    finishedAt: run.finishedAtMs ? new Date(run.finishedAtMs).toISOString() : "",
    elapsedMs,
    currentStep,
    steps: run.steps.slice(),
    events: run.events.slice(-30),
    error: run.error || "",
    result: run.result || null
  };
}

function createStoredAnalysisProgress(requestId, meta = {}, now = Date.now) {
  const id = cleanRequestId(requestId);
  if (!id) return null;
  cleanupAnalysisProgressRuns(now());
  const run = {
    requestId: id,
    status: "running",
    market: meta.market || "",
    symbol: meta.symbol || "",
    force: Boolean(meta.force),
    startedAtMs: now(),
    finishedAtMs: null,
    updatedAtMs: now(),
    currentStep: null,
    steps: [],
    events: [],
    error: "",
    result: null
  };
  const tracker = createAnalysisProgressTracker((event) => {
    run.updatedAtMs = now();
    const normalized = {
      ...event,
      durationMs: Number(event.durationMs) || 0
    };
    if (event.status === "running") {
      run.currentStep = {
        stage: event.stage,
        message: event.message,
        status: "running",
        detail: event.detail || {},
        startedAtMs: now()
      };
    } else if (event.status === "completed" || event.status === "failed") {
      run.steps.push(normalized);
      if (run.currentStep?.stage === event.stage) run.currentStep = null;
    } else if (event.status === "info" && run.currentStep?.stage === event.stage) {
      run.currentStep = {
        ...run.currentStep,
        message: event.message || run.currentStep.message,
        detail: { ...(run.currentStep.detail || {}), ...(event.detail || {}) }
      };
    }
    run.events.push(normalized);
    if (run.events.length > 60) run.events.splice(0, run.events.length - 60);
  }, now);
  analysisProgressRuns.set(id, run);
  return {
    requestId: id,
    tracker,
    complete(result = {}) {
      run.status = "completed";
      run.finishedAtMs = now();
      run.updatedAtMs = run.finishedAtMs;
      run.currentStep = null;
      run.result = result;
      return progressRunSnapshot(run, now());
    },
    fail(error) {
      run.status = "failed";
      run.finishedAtMs = now();
      run.updatedAtMs = run.finishedAtMs;
      run.currentStep = null;
      run.error = error?.message || String(error || "未知错误");
      return progressRunSnapshot(run, now());
    },
    snapshot() {
      return progressRunSnapshot(run, now());
    }
  };
}

function getStoredAnalysisProgress(requestId, now = Date.now) {
  cleanupAnalysisProgressRuns(now());
  return progressRunSnapshot(analysisProgressRuns.get(cleanRequestId(requestId)), now());
}

function getActiveAnalysisProgressCount(now = Date.now) {
  cleanupAnalysisProgressRuns(now());
  return [...analysisProgressRuns.values()].filter((run) => run.status === "running").length;
}

module.exports = {
  createAnalysisProgressTracker,
  cleanRequestId,
  createStoredAnalysisProgress,
  getStoredAnalysisProgress,
  getActiveAnalysisProgressCount
};
