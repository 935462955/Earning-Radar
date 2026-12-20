const { URL } = require("node:url");

const { getUsRankings, getAshareRankings, getHkRankings, parseRankingOptions } = require("../features/ranking");
const { getUsCalendar, getAshareCalendar, getHkCalendar } = require("../features/calendar");
const { getUsCompanyProfiles, getAshareCompanyProfiles, getHkCompanyProfiles } = require("../features/companyProfiles");
const { getFinancials, getFinancialAnalysis, getFinancialMinesweeperAnalysis } = require("../features/financials");
const {
  createStoredAnalysisProgress,
  getStoredAnalysisProgress,
  getActiveAnalysisProgressCount
} = require("../features/financials/analysisProgress");
const {
  getResearchAnalysis,
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  retryResearchJob,
  reviseResearchJob
} = require("../features/research");
const { getChineseTranslation } = require("../features/translation");
const { getStatus } = require("../features/status");
const { getIndexDashboard, getIndexHistory } = require("../features/indices");
const {
  readWatchlistState,
  mergeStoredWatchlist,
  upsertStoredWatchlistItem,
  removeStoredWatchlistItem
} = require("../features/watchlist");
const { readRequestJson, sendJson } = require("./responses");
const { streamRankingResponse } = require("./rankingStream");
const { serveStatic } = require("./static");

function forceRefresh(searchParams) {
  return searchParams.get("force") === "1";
}

function marketFromParams(searchParams) {
  return searchParams.get("market") === "cn" ? "cn" : "us";
}

function researchInputFromRequest(body, searchParams) {
  return {
    urls: body.urls || searchParams.get("urls") || "",
    text: body.text || searchParams.get("text") || "",
    focus: body.focus || searchParams.get("focus") || "",
    lookbackDays: body.lookbackDays || searchParams.get("lookbackDays") || "",
    verificationMaxRounds: body.verificationMaxRounds || searchParams.get("verificationMaxRounds") || "",
    autoDiscover:
      body.autoDiscover === true ||
      body.autoDiscover === 1 ||
      searchParams.get("autoDiscover") === "1" ||
      searchParams.get("autoDiscover") === "true"
  };
}

async function route(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const { pathname, searchParams } = requestUrl;

  try {
    if (pathname === "/api/rankings/stream") {
      await streamRankingResponse(req, res, requestUrl, "us");
      return;
    }
    if (pathname === "/api/ashare-rankings/stream") {
      await streamRankingResponse(req, res, requestUrl, "cn");
      return;
    }
    if (pathname === "/api/hk-rankings/stream") {
      await streamRankingResponse(req, res, requestUrl, "hk");
      return;
    }
    if (pathname === "/api/rankings") {
      const options = parseRankingOptions(searchParams);
      sendJson(res, 200, await getUsRankings(forceRefresh(searchParams), options));
      return;
    }
    if (pathname === "/api/ashare-rankings") {
      const options = parseRankingOptions(searchParams);
      sendJson(res, 200, await getAshareRankings(forceRefresh(searchParams), options));
      return;
    }
    if (pathname === "/api/hk-rankings") {
      const options = parseRankingOptions(searchParams);
      sendJson(res, 200, await getHkRankings(forceRefresh(searchParams), options));
      return;
    }
    if (pathname === "/api/calendar") {
      sendJson(res, 200, await getUsCalendar(searchParams.get("month"), forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/ashare-calendar") {
      sendJson(res, 200, await getAshareCalendar(searchParams.get("month"), forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/hk-calendar") {
      sendJson(res, 200, await getHkCalendar(searchParams.get("month"), forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/company-profiles") {
      sendJson(
        res,
        200,
        await getUsCompanyProfiles(searchParams.get("symbols") || "", forceRefresh(searchParams))
      );
      return;
    }
    if (pathname === "/api/ashare-company-profiles") {
      sendJson(
        res,
        200,
        await getAshareCompanyProfiles(searchParams.get("symbols") || "", forceRefresh(searchParams))
      );
      return;
    }
    if (pathname === "/api/hk-company-profiles") {
      sendJson(
        res,
        200,
        await getHkCompanyProfiles(searchParams.get("symbols") || "", forceRefresh(searchParams))
      );
      return;
    }
    if (pathname === "/api/translate") {
      sendJson(res, 200, await getChineseTranslation(searchParams.get("text") || "", forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/watchlist") {
      if (req.method === "GET") {
        const watchlist = await readWatchlistState();
        sendJson(res, 200, { ...watchlist, storage: "local-file" });
        return;
      }
      if (req.method === "POST") {
        const body = await readRequestJson(req, 8 * 1024 * 1024);
        const items = body.item
          ? await upsertStoredWatchlistItem(body.item)
          : await mergeStoredWatchlist(body.items || []);
        sendJson(res, 200, { initialized: true, items, storage: "local-file" });
        return;
      }
      if (req.method === "DELETE") {
        const items = await removeStoredWatchlistItem(searchParams.get("key") || "");
        sendJson(res, 200, { initialized: true, items, storage: "local-file" });
        return;
      }
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    if (pathname === "/api/financials") {
      sendJson(
        res,
        200,
        await getFinancials(marketFromParams(searchParams), searchParams.get("symbol") || "", forceRefresh(searchParams))
      );
      return;
    }
    if (pathname === "/api/financials/minesweeper") {
      sendJson(
        res,
        200,
        await getFinancialMinesweeperAnalysis(
          marketFromParams(searchParams),
          searchParams.get("symbol") || "",
          forceRefresh(searchParams)
        )
      );
      return;
    }
    if (pathname === "/api/financials/analyze/progress") {
      const progress = getStoredAnalysisProgress(searchParams.get("requestId") || "");
      sendJson(res, 200, progress || { status: "missing", requestId: searchParams.get("requestId") || "" });
      return;
    }
    if (pathname === "/api/financials/analyze/active") {
      sendJson(res, 200, { active: getActiveAnalysisProgressCount() });
      return;
    }
    if (pathname === "/api/financials/analyze") {
      const market = marketFromParams(searchParams);
      const symbol = searchParams.get("symbol") || "";
      const force = forceRefresh(searchParams);
      const cacheOnly = searchParams.get("cacheOnly") === "1";
      const mode = searchParams.get("mode") === "analysis" ? "analysis" : "validation";
      const progressRun = cacheOnly
        ? null
        : createStoredAnalysisProgress(searchParams.get("requestId") || "", { market, symbol, force });
      try {
        const result = await getFinancialAnalysis(market, symbol, force, {
          cacheOnly,
          mode,
          progressTracker: progressRun?.tracker || null
        });
        const analysisProgress = progressRun?.complete({
          cache: result.cache || "",
          gapRounds: Array.isArray(result.gapRounds) ? result.gapRounds.length : 0,
          provider: result.provider || ""
        });
        sendJson(res, 200, analysisProgress ? { ...result, analysisProgress } : result);
      } catch (error) {
        const analysisProgress = progressRun?.fail(error);
        sendJson(res, 500, {
          error: error?.message || String(error || "AI 分析失败"),
          analysisProgress: analysisProgress || null
        });
      }
      return;
    }
    if (pathname === "/api/research/analyze") {
      const body = req.method === "POST" ? await readRequestJson(req, 2 * 1024 * 1024) : {};
      sendJson(
        res,
        200,
        await getResearchAnalysis(researchInputFromRequest(body, searchParams), forceRefresh(searchParams))
      );
      return;
    }
    if (pathname === "/api/research/jobs") {
      if (req.method === "GET") {
        sendJson(
          res,
          200,
          await listResearchJobs({ limit: searchParams.get("limit") || "" })
        );
        return;
      }
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "Method Not Allowed" });
        return;
      }
      const body = await readRequestJson(req, 2 * 1024 * 1024);
      sendJson(res, 200, await createResearchJob(researchInputFromRequest(body, searchParams), forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/research/jobs/latest" && req.method === "GET") {
      const job = await getLatestResearchJob();
      sendJson(res, job ? 200 : 404, job || { error: "Research job not found" });
      return;
    }
    const researchJobMatch = pathname.match(/^\/api\/research\/jobs\/([^/]+)(?:\/([^/]+))?$/);
    if (researchJobMatch) {
      const [, jobId, action] = researchJobMatch;
      if (!action && req.method === "GET") {
        const job = await getResearchJob(jobId);
        sendJson(res, job ? 200 : 404, job || { error: "Research job not found" });
        return;
      }
      if (action === "approve" && req.method === "POST") {
        const body = await readRequestJson(req, 512 * 1024);
        const job = await approveResearchJob(jobId, body.plan || null);
        sendJson(res, job ? 200 : 404, job || { error: "Research job not found" });
        return;
      }
      if (action === "revise" && req.method === "POST") {
        const body = await readRequestJson(req, 512 * 1024);
        const job = await reviseResearchJob(jobId, body.feedback || "");
        sendJson(res, job ? 200 : 404, job || { error: "Research job not found" });
        return;
      }
      if (action === "retry" && req.method === "POST") {
        const job = await retryResearchJob(jobId);
        sendJson(res, job ? 200 : 404, job || { error: "Research job not found" });
        return;
      }
      sendJson(res, 405, { error: "Method Not Allowed" });
      return;
    }
    if (pathname === "/api/status") {
      sendJson(res, 200, await getStatus());
      return;
    }
    if (pathname === "/api/index-dashboard") {
      sendJson(res, 200, await getIndexDashboard(forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/index-dashboard/history") {
      const key = searchParams.get("key") || "csi500";
      sendJson(res, 200, await getIndexHistory(key, forceRefresh(searchParams)));
      return;
    }
    await serveStatic(req, res, pathname);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined
    });
  }
}

module.exports = {
  route
};
