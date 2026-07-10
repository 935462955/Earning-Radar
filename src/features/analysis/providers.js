const path = require("node:path");
const fs = require("node:fs/promises");

const { readAiConfig } = require("../../config/ai");
const { ROOT, CACHE_DIR } = require("../../config/runtime");
const { hashKey, ensureCacheDir } = require("../../core/cache");
const { financialAnalysisResponseSchema } = require("./context");
const {
  researchAnalysisResponseSchema,
  researchPlanResponseSchema,
  researchVerificationResponseSchema
} = require("../research/sources");
const {
  extractOpenAiText,
  parseAnalysisJson
} = require("./modelParsing");
const {
  isExecutableFile,
  commandHasPath,
  executableFromPath,
  codexCommandCandidates,
  resolveCodexCommand: resolveCodexCommandBase,
  codexCommandSetupHint: codexCommandSetupHintBase,
  spawnWithInput
} = require("./codexCli");

const AI_CONFIG = readAiConfig();
const OPENAI_SETTINGS = AI_CONFIG.openai || {};
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || OPENAI_SETTINGS.apiKey || "";
const OPENAI_MODEL = process.env.OPENAI_MODEL || OPENAI_SETTINGS.model || "gpt-4.1-mini";
const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || OPENAI_SETTINGS.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
const OPENAI_TIMEOUT_MS = Number(process.env.OPENAI_TIMEOUT_MS || OPENAI_SETTINGS.timeoutMs || 60000);
const CODEX_SETTINGS = AI_CONFIG.codex || {};
const ANALYSIS_PROVIDER = String(
  process.env.AI_ANALYSIS_PROVIDER || AI_CONFIG.analysisProvider || (OPENAI_API_KEY ? "openai" : "codex")
).toLowerCase();
const CODEX_COMMAND = process.env.CODEX_COMMAND || CODEX_SETTINGS.command || "codex";
const CODEX_MODEL = process.env.CODEX_MODEL || CODEX_SETTINGS.model || "";
const CODEX_TIMEOUT_MS = Number(process.env.CODEX_TIMEOUT_MS || CODEX_SETTINGS.timeoutMs || 3600000);
const CODEX_SANDBOX = process.env.CODEX_SANDBOX || CODEX_SETTINGS.sandbox || "read-only";
const CODEX_REASONING_EFFORT = process.env.CODEX_REASONING_EFFORT || CODEX_SETTINGS.reasoningEffort || "xhigh";
const CODEX_SERVICE_TIER = process.env.CODEX_SERVICE_TIER || CODEX_SETTINGS.serviceTier || "";
const CODEX_FAST_MODE =
  process.env.CODEX_FAST_MODE == null
    ? CODEX_SETTINGS.fastMode
    : !["0", "false", "no", "off"].includes(String(process.env.CODEX_FAST_MODE).toLowerCase());
const CODEX_CONFIG_OVERRIDES = normalizeCodexConfigOverrides(
  process.env.CODEX_CONFIG_OVERRIDES || CODEX_SETTINGS.configOverrides || {}
);

function codexTomlValue(value) {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value == null) return '""';
  return JSON.stringify(value);
}

function normalizeCodexConfigOverrides(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  if (typeof value === "object") {
    return Object.entries(value)
      .filter(([key, overrideValue]) => key && overrideValue !== undefined && overrideValue !== null && overrideValue !== "")
      .map(([key, overrideValue]) => `${key}=${codexTomlValue(overrideValue)}`);
  }
  const text = String(value || "").trim();
  if (!text) return [];
  try {
    return normalizeCodexConfigOverrides(JSON.parse(text));
  } catch {
    return text
      .split(/\s*(?:;;|\n)\s*/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
}

function pushCodexConfigArg(args, key, value) {
  if (value === undefined || value === null || value === "") return;
  args.push("-c", `${key}=${codexTomlValue(value)}`);
}

function appendCodexConfigArgs(args) {
  pushCodexConfigArg(args, "model_reasoning_effort", CODEX_REASONING_EFFORT);
  pushCodexConfigArg(args, "service_tier", CODEX_SERVICE_TIER);
  if (CODEX_FAST_MODE !== undefined && CODEX_FAST_MODE !== null && CODEX_FAST_MODE !== "") {
    pushCodexConfigArg(args, "features.fast_mode", Boolean(CODEX_FAST_MODE));
  }
  for (const override of CODEX_CONFIG_OVERRIDES) {
    args.push("-c", override);
  }
  return args;
}

function resolveCodexCommand(command = CODEX_COMMAND) {
  return resolveCodexCommandBase(command);
}

function codexCommandSetupHint(command = CODEX_COMMAND) {
  return codexCommandSetupHintBase(command);
}

async function fetchOpenAiResponse(body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_TIMEOUT_MS);
  try {
    const response = await fetch(`${OPENAI_BASE_URL}/responses`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(body)
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`OpenAI API ${response.status}: ${text.slice(0, 500)}`);
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function callCodexFinancialAnalysis(context) {
  await ensureCacheDir();
  const inputHash = hashKey(JSON.stringify(context));
  const schemaFile = path.join(CACHE_DIR, "financial-analysis.schema.json");
  const outputFile = path.join(CACHE_DIR, `codex-financial-analysis-${inputHash}-${Date.now()}.json`);
  await fs.writeFile(schemaFile, JSON.stringify(financialAnalysisResponseSchema(), null, 2));
  const prompt = [
    "你是严谨的财务报表分析助手。",
    "这是只读分析任务：不要修改文件，不要给买卖建议或目标价。",
    "主要基于下面 JSON 中的结构化财务数据、evidencePackage、externalContext、period、raw/display 数值和 accuracyNotes 做分析。",
    "优先使用 JSON 中的 evidencePackage 和 externalContext.webSupplement；如果产品壁垒/竞争格局/宏观政策/行业景气仍缺关键外部资料，可以在只读环境中用公开网页做少量联网检索补充，必须在 dataQuality 写明补充来源、日期和证据强弱。",
    "必须结合 evidencePackage.documents 的财报/公告正文摘录，包括 textSample、excerpts、riskExcerpts；不要只看结构化财务表。",
    "必须主动挖掘隐藏风险：利润和经营现金流背离、应收账款/存货异常增长、合同负债不足、毛利率或价格压力、客户集中、关联交易、诉讼担保、减值、流动性和收入确认风险。",
    "必须结合 context.minesweeperPrecheck 与 /minesweeper skill 的财报排雷方法论输出 minesweeper 字段。该框架是排除型风险分析，不是买入理由；有疑点要明确降级。",
    "minesweeper.rules 必须覆盖预检中的核心 PASS/WARN/FAIL/SKIP：WARN/FAIL 要写入 keyFindings 并反映到 risks/watchItems；SKIP 不能补猜，要写入 manualChecks 或 dataQuality，说明缺审计意见、附注、费用/减值、客户供应商、问询函或同业数据中的哪一类。",
    "必须额外分析：产品或服务是否有垄断性/寡头格局/替代风险，是否有定价权，业绩持续性，当前经济与货币政策约束，行业景气天花板，以及业绩增速确定性。",
    "必须输出 leaderValidation：按十倍股启动初期七项验证逐项给 0-100 分、状态、证据、缺口和风险。七项为 earningsAcceleration 业绩高增速且主业驱动、newProductMarket 新产品/新市场/决定性利好、marketCeiling 大天花板与渗透率阶段、supplyDemandBottleneck 满产/排队/溢价/合同负债/产能利用率供需硬信号、calculatorValidation 可用需求/份额/单价/毛利率/产能做测算、managementValidation 管理层增减持/回购/股权激励、institutionalValidation 机构持仓/股东户数/研报覆盖/盈利预测趋势。",
    "必须输出 gapReview：检查本轮结论还缺哪些关键证据；如果 context.gapSupplements 存在，必须说明哪些缺口已被补证材料填上，哪些仍未填上，并给出下一轮可执行搜索词。",
    "如果 context.gapReview 或 context.gapSupplements 存在，说明这是补证后的再分析；必须优先吸收 gapSupplements.documents 的正文摘要，不能重复说未检查联网补证。",
    "如果 context.gapSupplements 中 gapPlan.checksToSupplement 指向某个 leaderValidation 验证项，必须逐项处理：找到正文或可靠摘要就移入该项 evidence；仍找不到时，该项 missingEvidence 必须写明“已自动补搜/查询了哪些方向，但未找到可验证证据”的原因，不得写成让用户手动补充。",
    "补证结论必须区分：documents 正文证据、webResults 搜索摘要线索、search/fetch failures；不能把搜索摘要当作已验证事实，也不能在搜索失败时假装已经验证。",
    "产品壁垒和定价权需要结合 company.profile、evidencePackage.documents/excerpts、externalContext.companyOverride、毛利/经营利润/现金流、应收/存货/合同负债等证据；结构化资料缺失时，必须先检查 externalContext.companyOverride.documents/webResults 和 externalContext.webSupplement.companyOverride。",
    "当前经济、货币政策、行业天花板只允许引用 externalContext 中提供的信息；若 externalContext 包含 documents 网页/PDF正文摘要，可作为外部证据使用；若只有 webResults 搜索摘要，只能作为待验证线索。",
    "externalContext 可能包含服务端预先联网抓取的 FRED 指标、公开网页/PDF正文摘要和 DuckDuckGo Lite 搜索摘要；引用时必须说明来源和日期，正文证据强于搜索摘要。",
    "如果 externalContext.macroPolicy、industryView 或 companyOverride 的 status 为 partial，但包含 documents/webResults，必须先基于证据等级给出谨慎判断；完全没有资料时才写无法判断。",
    "缺失值为 null 时必须说明无法判断，不能补全或猜测。",
    "请用中文输出，并严格返回符合 output schema 的 JSON。",
    "",
    JSON.stringify(context)
  ].join("\n");
  const args = [
    "exec",
    "--cd",
    ROOT,
    "--sandbox",
    CODEX_SANDBOX,
    "--ephemeral",
    "--output-schema",
    schemaFile,
    "--output-last-message",
    outputFile,
    "--color",
    "never"
  ];
  if (CODEX_MODEL) args.push("--model", CODEX_MODEL);
  appendCodexConfigArgs(args);
  args.push("-");
  const resolvedCommand = resolveCodexCommand(CODEX_COMMAND);
  const result = await spawnWithInput(resolvedCommand, args, prompt, {
    timeoutMs: CODEX_TIMEOUT_MS,
    enoentHint: codexCommandSetupHint(CODEX_COMMAND)
  });
  let output = "";
  try {
    output = await fs.readFile(outputFile, "utf8");
  } catch {
    output = result.stdout;
  }
  return parseAnalysisJson(output);
}

async function callFinancialAnalysisModel(context) {
  const body = {
    model: OPENAI_MODEL,
    input: [
      {
        role: "system",
        content:
          "你是严谨的财务报表分析助手。必须用中文输出，只能分析用户提供的结构化财务数据、财报/公告正文摘录、服务端联网补充资料和外部上下文。必须结合 /minesweeper 财报排雷框架识别隐藏风险。不得给出买入、卖出、目标价或保证性结论。"
      },
      {
        role: "user",
        content:
          "请基于下面 JSON 分析公司的季度财务表现、产品壁垒、定价权、持续性、宏观货币政策影响、行业景气天花板和业绩增速确定性。必须结合 evidencePackage.documents 中的财报/公告正文摘录，特别是 riskExcerpts，主动寻找隐藏风险：利润和经营现金流背离、应收账款/存货异常增长、合同负债不足、毛利率或价格压力、客户集中、关联交易、诉讼担保、减值、流动性和收入确认风险。必须结合 context.minesweeperPrecheck 与 /minesweeper skill 的财报排雷框架输出 minesweeper 字段：该框架是排除型风险分析，不是买入理由；WARN/FAIL 必须进入 keyFindings 和 risks/watchItems，SKIP 只能写为待核验证据缺口，不能补猜。所有财务结论都必须引用具体报告期和具体数值；商业质量和宏观行业结论必须引用 company.profile、evidencePackage 或 externalContext。externalContext 可能包含服务端预先联网抓取的 FRED 指标、公开网页/PDF正文摘要和 DuckDuckGo Lite 搜索摘要；documents 正文可作为外部证据，webResults 只能作为待验证线索，引用时必须说明来源和日期。结构化资料缺少市场份额、竞争对手、客户认证、专利、宏观或行业数据时，必须先检查 externalContext.webSupplement、externalContext.companyOverride、macroPolicy.documents、industryView.documents 和 gapSupplements.documents；完全没有资料时才说明无法判断，并指出还需要哪类资料。必须输出 leaderValidation：按十倍股启动初期七项验证逐项给 0-100 分、证据、缺口和风险；必须输出 minesweeper：按财报排雷预检输出风险等级、分数、关键雷点、正面证据、待核验项和规则明细；必须输出 gapReview：说明本轮填补了哪些缺口、还剩哪些缺口、下一轮可查什么。请返回符合 schema 的 JSON。\n\n" +
          "如果 gapSupplements 中 gapPlan.checksToSupplement 指向某个七项验证卡片，必须逐项吸收补证：找到正文证据就写入该项 evidence；仍缺时 missingEvidence 必须说明已自动查询的方向和未能确认的原因，不能写成要求用户补充。必须区分正文证据、搜索摘要和抓取失败。\n\n" +
          JSON.stringify(context)
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "financial_statement_analysis",
        strict: true,
        schema: financialAnalysisResponseSchema()
      }
    },
    max_output_tokens: 5200
  };
  const response = await fetchOpenAiResponse(body);
  const text = extractOpenAiText(response);
  if (!text) throw new Error("OpenAI 返回为空");
  return JSON.parse(text);
}

async function callConfiguredFinancialAnalysisProvider(context) {
  if (ANALYSIS_PROVIDER === "codex") {
    return {
      provider: "codex",
      model: CODEX_MODEL || "codex default",
      analysis: await callCodexFinancialAnalysis(context)
    };
  }
  if (ANALYSIS_PROVIDER === "openai") {
    if (!OPENAI_API_KEY) {
      return {
        disabled: true,
        message: "未配置 OpenAI API Key。可在 config/ai.local.json 的 openai.apiKey 中填写，或启动服务时设置 OPENAI_API_KEY。",
        setup: "也可以把 analysisProvider 改成 codex，使用本地 Codex CLI 分析。"
      };
    }
    return {
      provider: "openai",
      model: OPENAI_MODEL,
      analysis: await callFinancialAnalysisModel(context)
    };
  }
  return {
    disabled: true,
    message: `未知 AI 分析 provider：${ANALYSIS_PROVIDER}`,
    setup: "请在 config/ai.local.json 中设置 analysisProvider 为 codex 或 openai。"
  };
}

async function callCodexResearchAnalysis(context) {
  await ensureCacheDir();
  const inputHash = hashKey(JSON.stringify(context));
  const schemaFile = path.join(CACHE_DIR, "research-analysis.schema.json");
  const outputFile = path.join(CACHE_DIR, `codex-research-analysis-${inputHash}-${Date.now()}.json`);
  await fs.writeFile(schemaFile, JSON.stringify(researchAnalysisResponseSchema(), null, 2));
  const prompt = [
    "你是严谨的买方行业研究整理助手。",
    "这是只读分析任务：不要修改文件，不要运行命令，不要联网检索，不要给买卖建议、目标价或保证性结论。",
    "只能基于下面 JSON 中的 sources、searches、textSample 和 sourceRules 分析；不得补充资料外事实。",
    "目标：汇总各类多源资料，找出当前景气度较高的行业、可能受益标的、证据链、反证和需要继续验证的数据。",
    "必须区分：已被多源证实的结论、只有单一来源的线索、仅来自搜索摘要的待验证线索。",
    "source.freshnessStatus=background 或只含 2024/2023 的资料只能作为历史背景；当前景气、估值低估、供不应求和推荐候选必须有 2026 或 timeWindow 内的资料支撑。",
    "如果 context.autoDiscover 为 true，说明资料由系统自动搜索发现；sources.impactScore 是影响力代理分，不是真实阅读量，不能当成事实引用。",
    "分析必须显式参考 context.investigationFramework：1）生活/产品入口：新业态、新产品、新应用场景、持续拓市场；2）专业数据入口：财报、调研、交流、投研、券商个股/行业数据、行业数据库、交易所公告中出现的景气上行/拐点/爆满；3）新闻/政策入口：政策扶持、产业建设、公司蓬勃发展。",
    "不要把资料缺口写成“缺少研报”本身；如果没有研报，应先看是否已有公告、财报、IR、券商数据页、行业数据、政府政策或新闻可替代验证。只有这些来源也不足时，才写为证据缺口。",
    "优先寻找“持续高成长 + 持续新品/新应用 + 市场拓展 + 供不应求/卖方市场 + 政策或产业趋势共振”的行业和公司；如果只命中单一线索，必须降低置信度。",
    "行业景气证据优先关注：需求旺盛、产品供不应求、价格上行、订单/合同负债增长、库存去化、产能利用率、资本开支、政策/周期驱动、公司业绩验证。",
    "marketView 和 crossSignals 中要覆盖三条调研入口的交叉信号；watchItems 中要列出后续应跟踪的新品、应用场景、订单/价格/库存/产能、政策和公告验证项。",
    "标的必须有来源证据，不能凭概念联想添加公司。对每个标的写明行业、逻辑、证据、风险。",
    "targets 是“研究标的全集”而非买卖建议；必须同时承载低估候选和高景气观察标的，并按五项打分给证据：行业景气、业绩涨幅、增长持续性、价值低估、供不应求/卖方市场。",
    "targets 必须优先返回估值相对低估或合理且有估值证据的候选；高景气但估值不低的龙头只能写成“产业锚/高景气观察”，不得排在 valuation>=60 的低估候选前面。",
    "不得仅因估值证据不足而省略有公司级来源证据的标的：应保留在 targets，降低 valuation 和总分，并在 recommendationLevel 标为“高景气观察/产业锚，估值未确认或不低估”。如果输入资料中出现可识别上市公司，targets 不得返回空数组；只有全部资料都没有公司级线索时才允许为空。",
    "如果资料只证明行业热度但不能证明低估，必须把估值缺口写入 evidenceGaps 和 target.missingEvidence，并建议继续补搜低估、滞涨、二线龙头或估值分位更低的替代候选。",
    "每个 target 还必须输出 leaderValidation，逐项覆盖七项：1 业绩超高增速且主业驱动；2 新产品/新市场/决定性利好；3 业务具备现象级想象力和大天花板；4 财报/调研出现满产、排队、溢价、合同负债、产能利用率等供需硬信号；5 逻辑经得起计算器测算；6 管理层增持/减持验证；7 机构偏好、股东户数、研报覆盖和盈利预测趋势。",
    "hotIndustries 必须填写 penetrationView、inflectionSignals、bottleneckSegments、exclusionRedFlags；没有证据时用空字符串或空数组，并在风险/缺口中说明。",
    "估值低估必须有 PE/PB/PS/EV/EBITDA/PEG、历史分位、同业比较、现金流收益率、利润与市值匹配等证据；没有就把 valuation 降低并写入 missingEvidence。",
    "估值低估是硬约束：valuation<40 时 score 不得超过60；valuation<55 时 score 不得超过70，除非 recommendationLevel 明确说明是非低估观察标的。",
    "供不应求必须有供给偏紧、产能满载、交付周期、排产饱满、库存紧张、涨价、配额供应或订单超过产能等证据；仅有需求增加不能等同供不应求，只能写成需求改善线索并降低 supplyDemand 分。",
    "增长持续性必须看订单/合同负债/产能/新品/价格/客户扩展/管理层指引/行业周期；只有单期业绩暴增不能给高确定性。",
    "如果发现估值、政策原文、生活/产品入口、公司级财报/IR覆盖、供需硬证据或近期性不足，要在 evidenceGaps 和对应 target.missingEvidence 写出可补查的具体缺口。",
    "请用中文输出，并严格返回符合 output schema 的 JSON。",
    "",
    JSON.stringify(context)
  ].join("\n");
  const args = [
    "exec",
    "--cd",
    ROOT,
    "--sandbox",
    CODEX_SANDBOX,
    "--ephemeral",
    "--output-schema",
    schemaFile,
    "--output-last-message",
    outputFile,
    "--color",
    "never"
  ];
  if (CODEX_MODEL) args.push("--model", CODEX_MODEL);
  appendCodexConfigArgs(args);
  args.push("-");
  const resolvedCommand = resolveCodexCommand(CODEX_COMMAND);
  const result = await spawnWithInput(resolvedCommand, args, prompt, {
    timeoutMs: CODEX_TIMEOUT_MS,
    enoentHint: codexCommandSetupHint(CODEX_COMMAND)
  });
  let output = "";
  try {
    output = await fs.readFile(outputFile, "utf8");
  } catch {
    output = result.stdout;
  }
  return parseAnalysisJson(output);
}

async function callResearchAnalysisModel(context) {
  const body = {
    model: OPENAI_MODEL,
    input: [
      {
        role: "system",
        content:
          "你是严谨的买方行业研究整理助手。必须用中文输出，只能基于用户提供或系统自动发现的多源资料、网页正文和搜索摘要做归纳，不得给买卖建议或目标价。sources.impactScore 只是影响力代理分，不是真实阅读量。source.freshnessStatus=background 或只含 2024/2023 的资料只能作为历史背景。分析必须参考三条调研入口：生活/产品的新业态新品新应用，专业数据中的财报调研交流投研、券商个股/行业数据、行业数据库和交易所公告景气信号，新闻/政策中的扶持和产业建设。targets 是低估候选与高景气观察标的的全集，必须逐项验证行业景气、业绩涨幅、增长持续性、价值低估、供不应求/卖方市场，并按七项龙头潜力标准输出证据。必须优先返回估值相对低估或合理且有估值证据的候选；高景气但估值不低或估值未确认的公司仍要保留为产业锚或观察标的，不能因为估值不足直接从 targets 删除。"
      },
      {
        role: "user",
        content:
          "请汇总下面 JSON 中的公告、财报、券商数据、行业数据、政策新闻、研报等多源资料，找出当前景气行业和研究标的。必须按 context.investigationFramework 做交叉审视：生活/产品入口看新业态、新品、新应用和市场拓展；专业数据入口看财报、调研、交流、投研、券商个股/行业数据、行业数据库和交易所公告中的景气上行、拐点和爆满；新闻/政策入口看政策扶持、产业建设和公司发展。优先寻找持续高成长、持续出新品、持续拓市场、产品出现新应用场景、符合产业趋势且供不应求/卖方市场的公司。hotIndustries 必须说明渗透率/阶段、技术/市场/需求/价格拐点、瓶颈环节和排除红线。targets 是低估候选与高景气观察标的的全集；对所有有公司级来源线索的标的按行业景气、业绩涨幅、增长持续性、价值低估、供不应求/卖方市场五项给 0-100 分和证据，并输出 leaderValidation：业绩超高增速、新产品/新市场、大天花板、满产排队溢价、计算器测算、管理层验证、机构/筹码验证。估值低估必须有 PE/PB/PS/PEG、历史分位、同业比较、现金流收益率或市值利润匹配证据；valuation<55 的高景气龙头应写成产业锚/观察标的，不要排在 valuation>=60 的低估候选前面，但不能仅因估值不足从 targets 删除。估值没有证据就降分并写缺口，同时建议继续补搜低估、滞涨、二线龙头或估值分位更低的替代候选；如果输入中出现可识别上市公司，targets 不得为空。只有需求增加不能等同供不应求。不得把“没有研报”本身作为缺口，只有公告、数据、政策、新闻等替代来源也无法验证时才写证据不足。必须标明证据来源和置信度，区分正文证据与搜索摘要线索；资料不足时写待验证，不得编造事实或公司。若为自动发现资料，请说明真实阅读量不可得，影响力分仅用于来源排序。请返回符合 schema 的 JSON。\n\n" +
          JSON.stringify(context)
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "research_radar_analysis",
        strict: true,
        schema: researchAnalysisResponseSchema()
      }
    },
    max_output_tokens: 3200
  };
  const response = await fetchOpenAiResponse(body);
  const text = extractOpenAiText(response);
  if (!text) throw new Error("OpenAI 返回为空");
  return JSON.parse(text);
}

async function callConfiguredResearchAnalysisProvider(context) {
  if (ANALYSIS_PROVIDER === "codex") {
    return {
      provider: "codex",
      model: CODEX_MODEL || "codex default",
      analysis: await callCodexResearchAnalysis(context)
    };
  }
  if (ANALYSIS_PROVIDER === "openai") {
    if (!OPENAI_API_KEY) {
      return {
        disabled: true,
        message: "未配置 OpenAI API Key。可在 config/ai.local.json 的 openai.apiKey 中填写，或启动服务时设置 OPENAI_API_KEY。",
        setup: "也可以把 analysisProvider 改成 codex，使用本地 Codex CLI 分析。"
      };
    }
    return {
      provider: "openai",
      model: OPENAI_MODEL,
      analysis: await callResearchAnalysisModel(context)
    };
  }
  return {
    disabled: true,
    message: `未知 AI 分析 provider：${ANALYSIS_PROVIDER}`,
    setup: "请在 config/ai.local.json 中设置 analysisProvider 为 codex 或 openai。"
  };
}

async function callCodexResearchPlan(context) {
  await ensureCacheDir();
  const inputHash = hashKey(JSON.stringify(context));
  const schemaFile = path.join(CACHE_DIR, "research-plan.schema.json");
  const outputFile = path.join(CACHE_DIR, `codex-research-plan-${inputHash}-${Date.now()}.json`);
  await fs.writeFile(schemaFile, JSON.stringify(researchPlanResponseSchema(), null, 2));
  const prompt = [
    "你是买方行业研究任务规划员。",
    "这是只读规划任务：不要修改文件，不要运行命令，不要联网检索，不要给买卖建议或目标价。",
    "目标是为调研雷达生成一个可执行的多源调研计划，后续服务端会按你给出的 queries 搜索、抓取和汇总资料。",
    "如果 context.marketPulse 存在，说明服务端已经联网抓取了近期市场脉冲线索；你必须先从这些线索中提炼候选热点，再生成 searchTopics，不要使用固定行业名单或自身记忆替代近期线索。",
    "如果用户没有输入主题且 marketPulse 为空，才制定宽口径自动发现方案。",
    "计划必须覆盖三条调研入口：生活/产品的新业态新品新应用，专业数据中的财报调研交流投研、券商个股/行业数据、行业数据库和交易所公告景气信号，新闻/政策中的扶持和产业建设。",
    "请把用户输入的研究主题、链接和正文情况纳入计划；如果用户没有输入主题，就规划一个近期高影响力资料的自动发现方案。",
    "每个 searchTopics.queries 都要是可以直接投给搜索引擎的中文查询语句，优先包含年份、资料类型、行业词和验证方向。",
    "计划必须为推荐候选标的准备证据：行业景气、业绩高增、增长持续性、估值低估、供不应求/卖方市场，以及七项龙头验证：业绩超高增速、新产品/新市场、大天花板、满产排队溢价、计算器测算、管理层验证、机构/筹码验证。",
    "计划必须显式安排六类补证入口：1）政策原文/主管部门/项目清单；2）生活/产品入口的新产品、新应用、客户和销量/出货；3）候选公司的财报、业绩预告、IR、调研纪要、交易所公告、订单和现金流；4）估值低估的 PE/PB/PS/PEG、历史分位、同业比较、市值利润匹配，来源可以是券商数据页、东方财富/同花顺/雪球、公告或行业数据库；5）管理层增持/减持/回购/股权激励；6）北向、公募、社保、股东户数、机构调研频次和盈利预测上修。",
    "计划必须安排低估候选专项搜索：围绕高景气行业补搜低估、滞涨、二线龙头、估值分位、PE/PB/PS/PEG、同业比较、现金流收益率和市值利润匹配，避免最终只返回已经充分定价的热门龙头。",
    "validationChecklist 要明确后续如何确认：多源交叉、正文优先、搜索摘要降级、风险/反证、是否有供需/价格/订单/政策证据。",
    "请用中文输出，并严格返回符合 output schema 的 JSON。",
    "",
    JSON.stringify(context)
  ].join("\n");
  const args = [
    "exec",
    "--cd",
    ROOT,
    "--sandbox",
    CODEX_SANDBOX,
    "--ephemeral",
    "--output-schema",
    schemaFile,
    "--output-last-message",
    outputFile,
    "--color",
    "never"
  ];
  if (CODEX_MODEL) args.push("--model", CODEX_MODEL);
  appendCodexConfigArgs(args);
  args.push("-");
  const resolvedCommand = resolveCodexCommand(CODEX_COMMAND);
  const result = await spawnWithInput(resolvedCommand, args, prompt, {
    timeoutMs: CODEX_TIMEOUT_MS,
    enoentHint: codexCommandSetupHint(CODEX_COMMAND)
  });
  let output = "";
  try {
    output = await fs.readFile(outputFile, "utf8");
  } catch {
    output = result.stdout;
  }
  return parseAnalysisJson(output);
}

async function callResearchPlanModel(context) {
  const body = {
    model: OPENAI_MODEL,
    input: [
      {
        role: "system",
        content:
          "你是买方行业研究任务规划员。必须用中文输出，只制定调研计划，不得给买卖建议或目标价。"
      },
      {
        role: "user",
        content:
          "请基于下面 JSON 生成调研雷达的多源调研计划。如果 marketPulse 存在，必须先从近期市场脉冲线索中提炼候选热点，再生成 searchTopics，不能使用固定行业名单或自身记忆替代近期线索。计划要覆盖三条入口：生活/产品的新业态新品新应用，专业数据中的财报调研交流投研、券商个股/行业数据、行业数据库和交易所公告景气信号，新闻/政策中的扶持和产业建设。计划还要服务后续推荐候选标的筛选：行业景气、业绩高增、增长持续性、估值低估、供不应求/卖方市场，并覆盖七项龙头验证：业绩超高增速、新产品/新市场、大天花板、满产排队溢价、计算器测算、管理层验证、机构/筹码验证。必须安排政策原文、产品/客户/销量、公司财报/IR/订单/现金流、估值分位/同业比较、管理层增减持、机构持仓/股东户数六类补证查询；还必须安排低估候选专项搜索，围绕高景气行业查低估、滞涨、二线龙头、估值分位、PE/PB/PS/PEG、同业比较、现金流收益率和市值利润匹配，避免最后只返回已充分定价的热门龙头。如果没有研报，要主动使用公告、数据页、政策和新闻等替代来源。searchTopics.queries 要能直接用于搜索引擎；validationChecklist 要说明如何验证证据和反证。请返回符合 schema 的 JSON。\n\n" +
          JSON.stringify(context)
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "research_radar_plan",
        strict: true,
        schema: researchPlanResponseSchema()
      }
    },
    max_output_tokens: 1600
  };
  const response = await fetchOpenAiResponse(body);
  const text = extractOpenAiText(response);
  if (!text) throw new Error("OpenAI 返回为空");
  return JSON.parse(text);
}

async function callConfiguredResearchPlanProvider(context) {
  if (ANALYSIS_PROVIDER === "codex") {
    return {
      provider: "codex",
      model: CODEX_MODEL || "codex default",
      plan: await callCodexResearchPlan(context)
    };
  }
  if (ANALYSIS_PROVIDER === "openai") {
    if (!OPENAI_API_KEY) {
      return {
        disabled: true,
        message: "未配置 OpenAI API Key。可在 config/ai.local.json 的 openai.apiKey 中填写，或启动服务时设置 OPENAI_API_KEY。",
        setup: "也可以把 analysisProvider 改成 codex，使用本地 Codex CLI 分析。"
      };
    }
    return {
      provider: "openai",
      model: OPENAI_MODEL,
      plan: await callResearchPlanModel(context)
    };
  }
  return {
    disabled: true,
    message: `未知 AI 分析 provider：${ANALYSIS_PROVIDER}`,
    setup: "请在 config/ai.local.json 中设置 analysisProvider 为 codex 或 openai。"
  };
}

async function callCodexResearchVerification(context) {
  await ensureCacheDir();
  const inputHash = hashKey(JSON.stringify(context));
  const schemaFile = path.join(CACHE_DIR, "research-verification.schema.json");
  const outputFile = path.join(CACHE_DIR, `codex-research-verification-${inputHash}-${Date.now()}.json`);
  await fs.writeFile(schemaFile, JSON.stringify(researchVerificationResponseSchema(), null, 2));
  const prompt = [
    "你是买方研究质控员。",
    "这是只读验证任务：不要修改文件，不要运行命令，不要联网检索，不要给买卖建议或目标价。",
    "请检查 analysis 是否兑现 plan 和 investigationFramework：三条调研入口是否覆盖，结论是否有来源证据，是否混用了正文证据和搜索摘要线索，是否遗漏反证/风险。",
    "如果当前结论依赖 source.freshnessStatus=background、2024/2023 旧资料或 timeWindow 外材料，而缺少 2026/近期补证，必须判为 needs_more_research。",
    "请重点验证推荐候选标的是否逐项覆盖：行业景气、业绩涨幅、增长持续性、价值低估、供不应求/卖方市场，以及七项龙头验证：业绩超高增速、新产品/新市场、大天花板、满产排队溢价、计算器测算、管理层验证、机构/筹码验证；缺估值、供需、持续性、管理层、机构或测算证据时必须在 missingQueries 补搜。",
    "估值低估、政策原文、生活/产品入口、公司覆盖均衡、供需硬证据任一关键轴缺失时，不能 status=pass，必须给出 missingQueries。",
    "不能把需求增加、收入增长或利润增长直接当作供不应求；供不应求需要产能、交付、库存、涨价、排产或订单超过产能等更强证据。",
    "如果需要补充资料，请在 missingQueries 给出可直接搜索的查询语句；如果资料严重不足，用 status=insufficient。",
    "status=pass 只适用于证据覆盖基本够用、缺口和风险已明确标注的情况。",
    "请用中文输出，并严格返回符合 output schema 的 JSON。",
    "",
    JSON.stringify(context)
  ].join("\n");
  const args = [
    "exec",
    "--cd",
    ROOT,
    "--sandbox",
    CODEX_SANDBOX,
    "--ephemeral",
    "--output-schema",
    schemaFile,
    "--output-last-message",
    outputFile,
    "--color",
    "never"
  ];
  if (CODEX_MODEL) args.push("--model", CODEX_MODEL);
  appendCodexConfigArgs(args);
  args.push("-");
  const resolvedCommand = resolveCodexCommand(CODEX_COMMAND);
  const result = await spawnWithInput(resolvedCommand, args, prompt, {
    timeoutMs: CODEX_TIMEOUT_MS,
    enoentHint: codexCommandSetupHint(CODEX_COMMAND)
  });
  let output = "";
  try {
    output = await fs.readFile(outputFile, "utf8");
  } catch {
    output = result.stdout;
  }
  return parseAnalysisJson(output);
}

async function callResearchVerificationModel(context) {
  const body = {
    model: OPENAI_MODEL,
    input: [
      {
        role: "system",
        content:
          "你是买方研究质控员。必须用中文输出，只验证给定研究结果的证据覆盖和缺口，不得给买卖建议或目标价。推荐候选标的必须逐项覆盖行业景气、业绩涨幅、增长持续性、价值低估、供不应求/卖方市场，并按七项龙头验证给出证据。依赖旧资料、缺估值、缺政策原文、缺产品/客户数据、公司覆盖不均衡、供需硬证据不足、缺管理层或机构筹码验证时不能通过。"
      },
      {
        role: "user",
        content:
          "请验证下面 JSON 中的调研雷达结果。检查是否覆盖计划和三条调研入口，区分正文证据与搜索摘要线索，指出证据缺口、反证和需要补搜的查询。尤其检查 targets 是否分别有行业景气、业绩涨幅、增长持续性、估值低估、供不应求/卖方市场证据，以及 leaderValidation 七项证据；不能把需求增加直接当作供不应求。若有旧资料替代近期资料、估值证据不足、政策原文不足、生活/产品入口不足、公司覆盖不均衡、供需硬证据不足、管理层增减持缺失、机构/筹码验证缺失，status 必须是 needs_more_research 或 insufficient，并在 missingQueries 写可执行补搜。不要把“缺少研报”作为唯一缺口；必须要求补搜公告、财报/IR、券商数据页、行业数据库、政策原文、招投标、管理层持股公告、机构持仓或可信新闻等替代来源。请返回符合 schema 的 JSON。\n\n" +
          JSON.stringify(context)
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "research_radar_verification",
        strict: true,
        schema: researchVerificationResponseSchema()
      }
    },
    max_output_tokens: 1400
  };
  const response = await fetchOpenAiResponse(body);
  const text = extractOpenAiText(response);
  if (!text) throw new Error("OpenAI 返回为空");
  return JSON.parse(text);
}

async function callConfiguredResearchVerificationProvider(context) {
  if (ANALYSIS_PROVIDER === "codex") {
    return {
      provider: "codex",
      model: CODEX_MODEL || "codex default",
      verification: await callCodexResearchVerification(context)
    };
  }
  if (ANALYSIS_PROVIDER === "openai") {
    if (!OPENAI_API_KEY) {
      return {
        disabled: true,
        message: "未配置 OpenAI API Key。可在 config/ai.local.json 的 openai.apiKey 中填写，或启动服务时设置 OPENAI_API_KEY。",
        setup: "也可以把 analysisProvider 改成 codex，使用本地 Codex CLI 分析。"
      };
    }
    return {
      provider: "openai",
      model: OPENAI_MODEL,
      verification: await callResearchVerificationModel(context)
    };
  }
  return {
    disabled: true,
    message: `未知 AI 分析 provider：${ANALYSIS_PROVIDER}`,
    setup: "请在 config/ai.local.json 中设置 analysisProvider 为 codex 或 openai。"
  };
}

module.exports = {
  ANALYSIS_PROVIDER,
  extractOpenAiText,
  parseAnalysisJson,
  isExecutableFile,
  commandHasPath,
  executableFromPath,
  codexCommandCandidates,
  resolveCodexCommand,
  codexCommandSetupHint,
  spawnWithInput,
  fetchOpenAiResponse,
  callCodexFinancialAnalysis,
  callFinancialAnalysisModel,
  callConfiguredFinancialAnalysisProvider,
  callCodexResearchAnalysis,
  callResearchAnalysisModel,
  callConfiguredResearchAnalysisProvider,
  callCodexResearchPlan,
  callResearchPlanModel,
  callConfiguredResearchPlanProvider,
  callCodexResearchVerification,
  callResearchVerificationModel,
  callConfiguredResearchVerificationProvider
};
