const path = require("node:path");

const { ROOT } = require("../../config/runtime");
const { readJsonFile } = require("../../core/jsonFile");
const { normalizeTicker } = require("../../core/symbols");
const {
  normalizedSearchText,
  loadTickerMap,
  resolveTickerQueries
} = require("./tickerMap");

async function loadUniverse() {
  const config = await readJsonFile(path.join(ROOT, "config", "universe.json"));
  const symbols = [...new Set((config.symbols || []).map(normalizeTicker))];
  return { ...config, symbols };
}

module.exports = {
  loadUniverse,
  normalizedSearchText,
  loadTickerMap,
  resolveTickerQueries
};
