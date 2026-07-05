const path = require("node:path");
const fsSync = require("node:fs");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");

const { readAiConfig } = require("../../config/ai");
const { ROOT, CACHE_DIR } = require("../../config/runtime");
const { hashKey, ensureCacheDir } = require("../../core/cache");
const { financialAnalysisResponseSchema } = require("./context");
const { researchAnalysisResponseSchema } = require("../research/sources");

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
const CODEX_TIMEOUT_MS = Number(process.env.CODEX_TIMEOUT_MS || CODEX_SETTINGS.timeoutMs || 180000);
const CODEX_SANDBOX = process.env.CODEX_SANDBOX || CODEX_SETTINGS.sandbox || "read-only";

function extractOpenAiText(payload) {
  if (typeof payload?.output_text === "string") return payload.output_text;
  const chunks = [];
  for (const item of payload?.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === "string") chunks.push(content.text);
      if (typeof content.output_text === "string") chunks.push(content.output_text);
    }
  }
  return chunks.join("\n").trim();
}

function parseAnalysisJson(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("分析结果为空");
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim());
    const objectMatch = trimmed.match(/\{[\s\S]*\}/);
    if (objectMatch?.[0]) return JSON.parse(objectMatch[0]);
    throw new Error("分析结果不是有效 JSON");
  }
}

function isExecutableFile(filePath) {
  try {
    return fsSync.statSync(filePath).isFile() && fsSync.accessSync(filePath, fsSync.constants.X_OK) === undefined;
  } catch {
    return false;
  }
}

function commandHasPath(command) {
  return String(command || "").includes("/") || String(command || "").includes("\\");
}

function executableFromPath(command, extraDirs = []) {
  if (!command || commandHasPath(command)) return "";
  const dirs = [...new Set([...(process.env.PATH || "").split(path.delimiter), ...extraDirs].filter(Boolean))];
  for (const dir of dirs) {
    const candidate = path.join(dir, command);
    if (isExecutableFile(candidate)) return candidate;
  }
  return "";
}

function codexCommandCandidates() {
  return [
    executableFromPath("codex"),
    "/Applications/Codex.app/Contents/Resources/codex",
    path.join(process.env.HOME || "", ".local/bin/codex"),
    path.join(process.env.HOME || "", ".codex/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex"
  ].filter(Boolean);
}

function resolveCodexCommand(command = CODEX_COMMAND) {
  const configured = String(command || "codex").trim() || "codex";
  if (commandHasPath(configured)) return configured;
  const fromPath = executableFromPath(configured);
  if (fromPath) return fromPath;
  if (configured === "codex") {
    const candidate = codexCommandCandidates().find(isExecutableFile);
    if (candidate) return candidate;
  }
  return configured;
}

function codexCommandSetupHint(command = CODEX_COMMAND) {
  const candidate = codexCommandCandidates().find(isExecutableFile);
  if (candidate) {
    return `无法启动 Codex CLI：找不到命令 ${command}。可以把 config/ai.local.json 里的 codex.command 改为绝对路径：${candidate}`;
  }
  return `无法启动 Codex CLI：找不到命令 ${command}。请先安装 Codex CLI，或在 config/ai.local.json 的 codex.command 填写可执行文件绝对路径。`;
}

function spawnWithInput(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || ROOT,
      env: { ...process.env, ...(options.env || {}) },
      stdio: ["pipe", "pipe", "pipe"]
    });
    const stdout = [];
    const stderr = [];
    let settled = false;
    let timer = null;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(new Error(`Codex 分析超时，已超过 ${(options.timeoutMs || CODEX_TIMEOUT_MS) / 1000} 秒`));
    }, options.timeoutMs || CODEX_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => {
      if (error.code === "ENOENT" && options.enoentHint) {
        finish(new Error(options.enoentHint));
        return;
      }
      finish(error);
    });
    child.on("close", (code) => {
      const out = Buffer.concat(stdout).toString("utf8");
      const err = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) {
        finish(new Error(`Codex exec 失败，退出码 ${code}: ${err || out}`));
        return;
      }
      finish(null, { stdout: out, stderr: err });
    });
    child.stdin.end(input);
  });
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
    "这是只读分析任务：不要修改文件，不要运行命令，不要联网检索，不要给买卖建议或目标价。",
    "只能基于下面 JSON 中的结构化财务数据、evidencePackage、period、raw/display 数值和 accuracyNotes 做分析。",
    "必须结合 evidencePackage.documents 的财报/公告正文摘录，包括 textSample、excerpts、riskExcerpts；不要只看结构化财务表。",
    "必须主动挖掘隐藏风险：利润和经营现金流背离、应收账款/存货异常增长、合同负债不足、毛利率或价格压力、客户集中、关联交易、诉讼担保、减值、流动性和收入确认风险。",
    "必须额外分析：产品或服务是否有垄断性/寡头格局/替代风险，是否有定价权，业绩持续性，当前经济与货币政策约束，行业景气天花板，以及业绩增速确定性。",
    "产品壁垒和定价权需要结合 company.profile、evidencePackage.documents/excerpts、毛利/经营利润/现金流、应收/存货/合同负债等证据；证据不足必须写无法判断。",
    "当前经济、货币政策、行业天花板只允许引用 externalContext 中提供的信息；没有提供就写缺少实时外部上下文，不能凭空判断。",
    "externalContext 可能包含服务端预先联网抓取的 FRED 指标和 DuckDuckGo Lite 搜索摘要；引用时必须说明来源和日期，搜索摘要只能作为线索，不能当作已验证事实。",
    "如果 externalContext.macroPolicy 或 industryView 的 status 为 partial，必须明确这是默认框架或待验证变量，不能当作实时宏观/行业结论。",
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
          "你是严谨的财务报表分析助手。必须用中文输出，只能分析用户提供的结构化财务数据、财报/公告正文摘录和外部上下文。不得给出买入、卖出、目标价或保证性结论。"
      },
      {
        role: "user",
        content:
          "请基于下面 JSON 分析公司的季度财务表现、产品壁垒、定价权、持续性、宏观货币政策影响、行业景气天花板和业绩增速确定性。必须结合 evidencePackage.documents 中的财报/公告正文摘录，特别是 riskExcerpts，主动寻找隐藏风险：利润和经营现金流背离、应收账款/存货异常增长、合同负债不足、毛利率或价格压力、客户集中、关联交易、诉讼担保、减值、流动性和收入确认风险。所有财务结论都必须引用具体报告期和具体数值；商业质量和宏观行业结论必须引用 company.profile、evidencePackage 或 externalContext。externalContext 可能包含服务端预先联网抓取的 FRED 指标和 DuckDuckGo Lite 搜索摘要；引用时必须说明来源和日期，搜索摘要只能作为线索，不能当作已验证事实。缺失值、资料缺失或缺少上下文必须说明无法判断，并指出还需要哪类资料。请返回符合 schema 的 JSON。\n\n" +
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
    max_output_tokens: 1800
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
    "目标：汇总各类专业资料，找出当前景气度较高的行业、可能受益标的、证据链、反证和需要继续验证的数据。",
    "必须区分：已被多源证实的结论、只有单一来源的线索、仅来自搜索摘要的待验证线索。",
    "如果 context.autoDiscover 为 true，说明资料由系统自动搜索发现；sources.impactScore 是影响力代理分，不是真实阅读量，不能当成事实引用。",
    "分析必须显式参考 context.investigationFramework：1）生活/产品入口：新业态、新产品、新应用场景、持续拓市场；2）专业资料入口：财报、调研、交流、投研中出现的景气上行/拐点/爆满；3）新闻/政策入口：政策扶持、产业建设、公司蓬勃发展。",
    "优先寻找“持续高成长 + 持续新品/新应用 + 市场拓展 + 供不应求/卖方市场 + 政策或产业趋势共振”的行业和公司；如果只命中单一线索，必须降低置信度。",
    "行业景气证据优先关注：需求旺盛、产品供不应求、价格上行、订单/合同负债增长、库存去化、产能利用率、资本开支、政策/周期驱动、公司业绩验证。",
    "marketView 和 crossSignals 中要覆盖三条调研入口的交叉信号；watchItems 中要列出后续应跟踪的新品、应用场景、订单/价格/库存/产能、政策和公告验证项。",
    "标的必须有来源证据，不能凭概念联想添加公司。对每个标的写明行业、逻辑、证据、风险。",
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
          "你是严谨的买方行业研究整理助手。必须用中文输出，只能基于用户提供或系统自动发现的专业资料、网页正文和搜索摘要做归纳，不得给买卖建议或目标价。sources.impactScore 只是影响力代理分，不是真实阅读量。分析必须参考三条调研入口：生活/产品的新业态新品新应用，专业资料中的财报调研交流投研景气信号，新闻/政策中的扶持和产业建设。"
      },
      {
        role: "user",
        content:
          "请汇总下面 JSON 中的研报/公告/行业资料，找出当前景气行业和相关标的。必须按 context.investigationFramework 做交叉审视：生活/产品入口看新业态、新品、新应用和市场拓展；专业资料入口看财报、调研、交流、投研中的景气上行、拐点和爆满；新闻/政策入口看政策扶持、产业建设和公司发展。优先寻找持续高成长、持续出新品、持续拓市场、产品出现新应用场景、符合产业趋势且供不应求/卖方市场的公司。必须标明证据来源和置信度，区分正文证据与搜索摘要线索；资料不足时写待验证，不得编造事实或公司。若为自动发现资料，请说明真实阅读量不可得，影响力分仅用于来源排序。请返回符合 schema 的 JSON。\n\n" +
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
    max_output_tokens: 2200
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
  callConfiguredResearchAnalysisProvider
};
