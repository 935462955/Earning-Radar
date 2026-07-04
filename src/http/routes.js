const fs = require("node:fs/promises");
const path = require("node:path");
const { URL } = require("node:url");

const {
  PORT,
  SEC_USER_AGENT,
  parseRankingOptions,
  getRankings,
  getAshareRankings,
  getCalendar,
  getAshareCalendar,
  getCompanyProfiles,
  getAshareCompanyProfiles,
  getChineseTranslation,
  getFinancials,
  getFinancialLlmAnalysis,
  getResearchAnalysis,
  loadUniverse
} = require("../legacy/services");

const ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(ROOT, "public");

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`请求体过大，最大 ${(maxBytes / 1024 / 1024).toFixed(1)}MB`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readRequestJson(req, maxBytes) {
  const body = await readRequestBody(req, maxBytes);
  if (!body.trim()) return {};
  return JSON.parse(body);
}

function sendSse(res, event, payload) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function streamRankingResponse(req, res, requestUrl, market) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  const startedAt = Date.now();
  let closed = false;
  req.on("close", () => {
    closed = true;
  });
  const progress = ({ stage, message, detail = {} }) => {
    if (closed) return;
    sendSse(res, "progress", {
      stage,
      message,
      detail,
      elapsedMs: Date.now() - startedAt,
      at: new Date().toISOString()
    });
  };
  try {
    const force = requestUrl.searchParams.get("force") === "1";
    const options = parseRankingOptions(requestUrl.searchParams);
    progress({
      stage: "start",
      message: force ? "开始强制刷新排名数据" : "开始读取排名数据"
    });
    const payload =
      market === "cn"
        ? await getAshareRankings(force, options, progress)
        : await getRankings(force, options, progress);
    progress({
      stage: "complete",
      message: `完成：${payload.totals?.ranked || 0} 家入榜`
    });
    if (!closed) sendSse(res, "result", payload);
  } catch (error) {
    if (!closed) {
      sendSse(res, "ranking-error", {
        error: error.message,
        elapsedMs: Date.now() - startedAt
      });
    }
  } finally {
    if (!closed) res.end();
  }
}

function contentType(filePath) {
  const ext = path.extname(filePath);
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml"
    }[ext] || "application/octet-stream"
  );
}

function isPublicFilePath(filePath) {
  const relative = path.relative(PUBLIC_DIR, filePath);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

async function serveStatic(req, res, pathname) {
  let filePath = pathname === "/" ? "/index.html" : pathname;
  if (filePath === "/ranking") filePath = "/index.html";
  if (filePath === "/calendar") filePath = "/calendar.html";
  if (filePath === "/ashare") filePath = "/ashare.html";
  if (filePath === "/ashare-calendar") filePath = "/ashare-calendar.html";
  if (filePath === "/financials") filePath = "/financials.html";
  if (filePath === "/research") filePath = "/research.html";
  const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!isPublicFilePath(resolved)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  try {
    const body = await fs.readFile(resolved);
    res.writeHead(200, {
      "Content-Type": contentType(resolved),
      "Cache-Control": "no-cache"
    });
    res.end(body);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

async function route(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (requestUrl.pathname === "/api/rankings/stream") {
      await streamRankingResponse(req, res, requestUrl, "us");
      return;
    }
    if (requestUrl.pathname === "/api/ashare-rankings/stream") {
      await streamRankingResponse(req, res, requestUrl, "cn");
      return;
    }
    if (requestUrl.pathname === "/api/rankings") {
      const force = requestUrl.searchParams.get("force") === "1";
      const options = parseRankingOptions(requestUrl.searchParams);
      sendJson(res, 200, await getRankings(force, options));
      return;
    }
    if (requestUrl.pathname === "/api/ashare-rankings") {
      const force = requestUrl.searchParams.get("force") === "1";
      const options = parseRankingOptions(requestUrl.searchParams);
      sendJson(res, 200, await getAshareRankings(force, options));
      return;
    }
    if (requestUrl.pathname === "/api/calendar") {
      const force = requestUrl.searchParams.get("force") === "1";
      const month = requestUrl.searchParams.get("month");
      sendJson(res, 200, await getCalendar(month, force));
      return;
    }
    if (requestUrl.pathname === "/api/ashare-calendar") {
      const force = requestUrl.searchParams.get("force") === "1";
      const month = requestUrl.searchParams.get("month");
      sendJson(res, 200, await getAshareCalendar(month, force));
      return;
    }
    if (requestUrl.pathname === "/api/company-profiles") {
      const force = requestUrl.searchParams.get("force") === "1";
      const symbols = requestUrl.searchParams.get("symbols") || "";
      sendJson(res, 200, await getCompanyProfiles(symbols, force));
      return;
    }
    if (requestUrl.pathname === "/api/ashare-company-profiles") {
      const force = requestUrl.searchParams.get("force") === "1";
      const symbols = requestUrl.searchParams.get("symbols") || "";
      sendJson(res, 200, await getAshareCompanyProfiles(symbols, force));
      return;
    }
    if (requestUrl.pathname === "/api/translate") {
      const force = requestUrl.searchParams.get("force") === "1";
      const text = requestUrl.searchParams.get("text") || "";
      sendJson(res, 200, await getChineseTranslation(text, force));
      return;
    }
    if (requestUrl.pathname === "/api/financials") {
      const force = requestUrl.searchParams.get("force") === "1";
      const market = requestUrl.searchParams.get("market") === "cn" ? "cn" : "us";
      const symbol = requestUrl.searchParams.get("symbol") || "";
      sendJson(res, 200, await getFinancials(market, symbol, force));
      return;
    }
    if (requestUrl.pathname === "/api/financials/analyze") {
      const force = requestUrl.searchParams.get("force") === "1";
      const cacheOnly = requestUrl.searchParams.get("cacheOnly") === "1";
      const market = requestUrl.searchParams.get("market") === "cn" ? "cn" : "us";
      const symbol = requestUrl.searchParams.get("symbol") || "";
      sendJson(res, 200, await getFinancialLlmAnalysis(market, symbol, force, { cacheOnly }));
      return;
    }
    if (requestUrl.pathname === "/api/research/analyze") {
      const force = requestUrl.searchParams.get("force") === "1";
      const body = req.method === "POST" ? await readRequestJson(req, 2 * 1024 * 1024) : {};
      const input = {
        urls: body.urls || requestUrl.searchParams.get("urls") || "",
        text: body.text || requestUrl.searchParams.get("text") || "",
        focus: body.focus || requestUrl.searchParams.get("focus") || "",
        autoDiscover:
          body.autoDiscover === true ||
          body.autoDiscover === 1 ||
          requestUrl.searchParams.get("autoDiscover") === "1" ||
          requestUrl.searchParams.get("autoDiscover") === "true"
      };
      sendJson(res, 200, await getResearchAnalysis(input, force));
      return;
    }
    if (requestUrl.pathname === "/api/status") {
      const universe = await loadUniverse();
      sendJson(res, 200, {
        ok: true,
        port: PORT,
        universeSize: universe.symbols.length,
        secUserAgent: SEC_USER_AGENT,
        now: new Date().toISOString()
      });
      return;
    }
    await serveStatic(req, res, requestUrl.pathname);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message,
      stack: process.env.NODE_ENV === "development" ? error.stack : undefined
    });
  }
}

module.exports = {
  route,
  serveStatic,
  streamRankingResponse,
  sendJson
};
