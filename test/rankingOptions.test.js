const test = require("node:test");
const assert = require("node:assert/strict");

const { parseRankingOptions } = require("../src/features/ranking/options");

test("排名参数允许按财报披露时间和方向选择服务端候选池", () => {
  const options = parseRankingOptions(new URLSearchParams("limit=200&sort=filingDate&direction=asc"));
  assert.equal(options.sortKey, "filingDate");
  assert.equal(options.sortDirection, "asc");
});

test("未知排名字段回退到综合分倒序", () => {
  const options = parseRankingOptions(new URLSearchParams("sort=revenue&direction=sideways"));
  assert.equal(options.sortKey, "score");
  assert.equal(options.sortDirection, "desc");
});
