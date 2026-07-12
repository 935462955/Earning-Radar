const { parseRankingOptions, getUsRankings, getAshareRankings, getHkRankings } = require("../features/ranking");
const { sendSse } = require("./responses");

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
    const payload = market === "cn"
      ? await getAshareRankings(force, options, progress)
      : market === "hk"
        ? await getHkRankings(force, options, progress)
        : await getUsRankings(force, options, progress);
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

module.exports = {
  streamRankingResponse
};
