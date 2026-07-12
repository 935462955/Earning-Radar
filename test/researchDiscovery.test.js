const test = require("node:test");
const assert = require("node:assert/strict");

const { researchSearchImpact } = require("../src/features/research/sourceExtraction");

test("research result scoring does not treat query terms as result evidence", () => {
  const impact = researchSearchImpact(
    {
      title: "FIFA World Cup 2026 fixtures, groups, teams & more",
      snippet: "The latest schedule and match information.",
      url: "https://example.com/world-cup"
    },
    "最近30天 2026年7月 世界模型 物理AI 机器人 新产品 客户 应用案例",
    0,
    ["世界模型", "物理AI", "机器人"]
  );

  assert.deepEqual(impact.matchedFocusKeywords, []);
  assert.ok(!impact.impactReasons.some((reason) => reason.startsWith("命中主题")));
});

test("research result scoring keeps genuinely topic-related results", () => {
  const impact = researchSearchImpact(
    {
      title: "机器人世界模型训练需要更丰富的物理数据",
      snippet: "企业正在建设物理AI数据生成和标注平台。",
      url: "https://example.com/physical-ai"
    },
    "最近30天 世界模型 机器人",
    0,
    ["世界模型", "物理AI", "机器人"]
  );

  assert.deepEqual(impact.matchedFocusKeywords, ["世界模型", "物理AI", "机器人"]);
  assert.ok(impact.impactReasons.some((reason) => reason.startsWith("命中主题")));
});
