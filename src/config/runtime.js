const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(ROOT, "public");
const CACHE_DIR = path.join(ROOT, ".cache");
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, ".data"));
const PORT = Number(process.env.PORT || 4173);
const SEC_USER_AGENT =
  process.env.SEC_USER_AGENT || "earnings-radar/0.1 contact@example.com";

module.exports = {
  ROOT,
  PUBLIC_DIR,
  CACHE_DIR,
  DATA_DIR,
  PORT,
  SEC_USER_AGENT
};
