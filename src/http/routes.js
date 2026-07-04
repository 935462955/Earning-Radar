const { URL } = require("node:url");

const { getUsRankings, getAshareRankings, parseRankingOptions } = require("../features/ranking");
const { getUsCalendar, getAshareCalendar } = require("../features/calendar");
const { getUsCompanyProfiles, getAshareCompanyProfiles } = require("../features/companyProfiles");
const { getFinancials, getFinancialAnalysis } = require("../features/financials");
const { getResearchAnalysis } = require("../features/research");
const { getChineseTranslation } = require("../features/translation");
const { getStatus } = require("../features/status");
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
    if (pathname === "/api/calendar") {
      sendJson(res, 200, await getUsCalendar(searchParams.get("month"), forceRefresh(searchParams)));
      return;
    }
    if (pathname === "/api/ashare-calendar") {
      sendJson(res, 200, await getAshareCalendar(searchParams.get("month"), forceRefresh(searchParams)));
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
    if (pathname === "/api/translate") {
      sendJson(res, 200, await getChineseTranslation(searchParams.get("text") || "", forceRefresh(searchParams)));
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
    if (pathname === "/api/financials/analyze") {
      sendJson(
        res,
        200,
        await getFinancialAnalysis(
          marketFromParams(searchParams),
          searchParams.get("symbol") || "",
          forceRefresh(searchParams),
          { cacheOnly: searchParams.get("cacheOnly") === "1" }
        )
      );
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
    if (pathname === "/api/status") {
      sendJson(res, 200, await getStatus());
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
