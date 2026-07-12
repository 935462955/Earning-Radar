const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CODEX_WEB_SEARCH,
  OPENAI_WEB_SEARCH,
  MANDATORY_WEB_RESEARCH_RULE,
  appendOpenAiWebSearch
} = require("../src/features/analysis/providers");

test("all configured AI providers receive mandatory web research support", () => {
  assert.equal(CODEX_WEB_SEARCH, true);
  assert.equal(OPENAI_WEB_SEARCH, true);
  assert.match(MANDATORY_WEB_RESEARCH_RULE, /必须先实际联网搜索补证/);
  assert.match(MANDATORY_WEB_RESEARCH_RULE, /公开来源未披露/);
  const body = appendOpenAiWebSearch({ model: "test", input: "test" });
  assert.deepEqual(body.tools, [{ type: "web_search" }]);
});
