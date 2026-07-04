const fsSync = require("node:fs");
const path = require("node:path");

const { ROOT } = require("./runtime");

function readJsonConfig(candidates, label) {
  for (const file of candidates.filter(Boolean)) {
    try {
      if (!fsSync.existsSync(file)) continue;
      const body = fsSync.readFileSync(file, "utf8");
      return JSON.parse(body);
    } catch (error) {
      console.warn(`Failed to read ${label} ${file}: ${error.message}`);
      return {};
    }
  }
  return {};
}

function readAiConfig() {
  return readJsonConfig(
    [
      process.env.AI_CONFIG_FILE,
      path.join(ROOT, "config", "ai.local.json")
    ],
    "AI config"
  );
}

function readAnalysisContextConfig() {
  return readJsonConfig(
    [
      process.env.ANALYSIS_CONTEXT_FILE,
      path.join(ROOT, "config", "analysis-context.local.json"),
      path.join(ROOT, "config", "analysis-context.json")
    ],
    "analysis context"
  );
}

module.exports = {
  readAiConfig,
  readAnalysisContextConfig
};
