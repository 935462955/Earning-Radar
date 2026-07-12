const fs = require("node:fs/promises");
const path = require("node:path");

const { PUBLIC_DIR } = require("../config/runtime");
const { sendJson } = require("./responses");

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
  if (filePath === "/hk") filePath = "/hk.html";
  if (filePath === "/hk-calendar") filePath = "/hk-calendar.html";
  if (filePath === "/financials") filePath = "/financials.html";
  if (filePath === "/watchlist") filePath = "/watchlist.html";
  if (filePath === "/research") filePath = "/research.html";
  if (filePath === "/research-history") filePath = "/research-history.html";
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

module.exports = {
  serveStatic,
  contentType
};
