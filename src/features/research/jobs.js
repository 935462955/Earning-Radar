const fs = require("node:fs/promises");
const path = require("node:path");

const {
  RESEARCH_DISCOVERY_RESULT_LIMIT,
  RESEARCH_DISCOVERY_FETCH_LIMIT,
  RESEARCH_DEFAULT_LOOKBACK_DAYS
} = require("../../config/serviceSettings");
const { CACHE_DIR } = require("../../config/runtime");
const { mapLimit } = require("../../core/async");
const { hashKey, readJson, readCache, writeCache } = require("../../core/cache");
const { sendDesktopNotification } = require("../../core/notify");
const { stableAnalysisInputForHash } = require("../analysis/context");
const {
  ANALYSIS_PROVIDER,
  callConfiguredResearchPlanProvider,
  callConfiguredResearchAnalysisProvider,
  callConfiguredResearchVerificationProvider
} = require("../analysis/providers");
const {
  RESEARCH_DIRECTION_FRAMEWORK,
  normalizeResearchUrl,
  researchUrlInputItems,
  parseResearchUrls,
  trimResearchText,
  fetchResearchUrlSource,
  fetchResearchSearchSources,
  fetchResearchMarketPulseSources,
  normalizeResearchQueries,
  normalizeResearchLookbackDays,
  researchTimeWindow,
  buildResearchAnalysisContext
} = require("./sources");

const RESEARCH_JOB_MAX_EVENTS = 80;
const RESEARCH_PLAN_QUERY_LIMIT = 12;
const RESEARCH_VERIFICATION_QUERY_LIMIT = envInteger(process.env.RESEARCH_VERIFICATION_QUERY_LIMIT, 10, 1, 20);
const RESEARCH_VERIFICATION_MAX_ROUNDS_DEFAULT = envInteger(process.env.RESEARCH_VERIFICATION_MAX_ROUNDS, 5, 0, 20);
const RESEARCH_FORCED_GAP_QUERY_LIMIT = envInteger(process.env.RESEARCH_FORCED_GAP_QUERY_LIMIT, 10, 1, 20);

const RESEARCH_JOBS = new Map();

function envInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function normalizeResearchVerificationMaxRounds(value) {
  return envInteger(value, RESEARCH_VERIFICATION_MAX_ROUNDS_DEFAULT, 0, 20);
}

function researchJobId() {
  return `research-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function researchJobCacheName(id) {
  return `research-job-${String(id || "").replace(/[^a-z0-9_-]/gi, "")}.json`;
}

function latestResearchJobCacheName() {
  return "research-job-latest.json";
}

async function readPersistedResearchJobCache(name) {
  try {
    return await readJson(path.join(CACHE_DIR, name));
  } catch {
    return null;
  }
}

function publicResearchJob(job) {
  if (!job) return null;
  const { promise, canRetry, ...payload } = job;
  return {
    ...payload,
    canRetry: ["ok", "error", "disabled"].includes(payload.status) && Boolean(researchRetryPlan(payload))
  };
}

function researchJobIsActive(status) {
  return ["planning", "running", "verifying"].includes(status);
}

function markInterruptedResearchJob(job) {
  if (!job || !researchJobIsActive(job.status)) return job;
  job.status = "error";
  job.stage = "interrupted";
  job.message = "服务重启后后台任务已中断，请重新发起调研。";
  job.updatedAt = new Date().toISOString();
  addResearchJobEvent(job, job.message, "interrupted");
  return job;
}

function addResearchJobEvent(job, message, stage = job.stage || "") {
  const event = {
    at: new Date().toISOString(),
    stage,
    message
  };
  job.events = [...(job.events || []), event].slice(-RESEARCH_JOB_MAX_EVENTS);
}

function updateResearchJob(job, patch = {}, message = "") {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  if (message) addResearchJobEvent(job, message, patch.stage || job.stage || "");
  const payload = publicResearchJob(job);
  writeCache(researchJobCacheName(job.id), payload).catch(() => {});
  writeCache(latestResearchJobCacheName(), payload).catch(() => {});
  return job;
}

async function loadResearchJob(id) {
  const cached = RESEARCH_JOBS.get(id);
  if (cached) return cached;
  const persisted = await readPersistedResearchJobCache(researchJobCacheName(id));
  if (!persisted) return null;
  if (researchJobIsActive(persisted.status)) {
    markInterruptedResearchJob(persisted);
    writeCache(researchJobCacheName(id), publicResearchJob(persisted)).catch(() => {});
    writeCache(latestResearchJobCacheName(), publicResearchJob(persisted)).catch(() => {});
  }
  RESEARCH_JOBS.set(id, persisted);
  return persisted;
}

async function scanLatestPersistedResearchJob() {
  let names = [];
  try {
    names = await fs.readdir(CACHE_DIR);
  } catch {
    return null;
  }
  let latest = null;
  for (const name of names) {
    if (!/^research-job-.+\.json$/.test(name) || name === latestResearchJobCacheName()) continue;
    const job = await readPersistedResearchJobCache(name);
    if (!job?.id) continue;
    let statTime = 0;
    try {
      statTime = (await fs.stat(path.join(CACHE_DIR, name))).mtimeMs;
    } catch {
      statTime = 0;
    }
    const time = Date.parse(job.updatedAt || job.createdAt || job.result?.generatedAt || "") || statTime || 0;
    if (!latest || time > latest.time) latest = { time, job };
  }
  return latest?.job || null;
}

function researchJobSummary(job) {
  const result = job?.result || {};
  const analysis = result.analysis || {};
  const verification = job?.verification || result.verification || {};
  const input = job?.input || {};
  const title =
    input.focus ||
    result.focus ||
    (input.autoDiscover || result.autoDiscover ? "自动发现资料" : "综合资料");
  return {
    id: job.id,
    status: job.status || "",
    stage: job.stage || "",
    title,
    provider: job.provider || result.provider || "",
    model: job.model || result.model || "",
    createdAt: job.createdAt || "",
    updatedAt: job.updatedAt || result.generatedAt || "",
    generatedAt: result.generatedAt || "",
    focus: input.focus || result.focus || "",
    autoDiscover: Boolean(input.autoDiscover || result.autoDiscover),
    lookbackDays: input.lookbackDays || "",
    sourceCount: result.sourceCount ?? (Array.isArray(job.sources) ? job.sources.length : null),
    usableSourceCount: result.usableSourceCount ?? null,
    hotIndustryCount: Array.isArray(analysis.hotIndustries) ? analysis.hotIndustries.length : 0,
    targetCount: Array.isArray(analysis.targets) ? analysis.targets.length : 0,
    verificationStatus: verification.status || "",
    summary: analysis.summary || job.message || result.message || "",
    hotIndustries: Array.isArray(analysis.hotIndustries)
      ? analysis.hotIndustries.slice(0, 5).map((item) => item?.industry).filter(Boolean)
      : [],
    targets: Array.isArray(analysis.targets)
      ? analysis.targets.slice(0, 5).map((item) => item?.name || item?.symbol).filter(Boolean)
      : [],
    eventCount: Array.isArray(job.events) ? job.events.length : 0,
    canRetry: ["ok", "error", "disabled"].includes(job.status) && Boolean(researchRetryPlan(job))
  };
}

function researchVerificationStatusLabel(status = "") {
  return (
    {
      pass: "验证通过",
      needs_more_research: "仍需补证",
      insufficient: "证据不足"
    }[status] || status || "未验证"
  );
}

function researchJobNotificationTitle(job) {
  const result = job?.result || {};
  const input = job?.input || {};
  return (
    input.focus ||
    result.focus ||
    (input.autoDiscover || result.autoDiscover ? "自动发现资料" : "综合资料")
  );
}

function researchJobNotificationMessage(job) {
  const analysis = job?.result?.analysis || {};
  const hotIndustryCount = Array.isArray(analysis.hotIndustries) ? analysis.hotIndustries.length : 0;
  const targetCount = Array.isArray(analysis.targets) ? analysis.targets.length : 0;
  const verification = job?.verification || job?.result?.verification || {};
  if (job.status === "ok") {
    return `完成：${hotIndustryCount} 个景气行业，${targetCount} 个候选标的；${researchVerificationStatusLabel(
      verification.status
    )}。`;
  }
  if (job.status === "disabled") {
    return `任务未执行：${job.message || "AI 分析未启用"}`;
  }
  return `任务失败：${job.message || "请打开调研雷达查看详情"}`;
}

async function notifyResearchJobTerminalState(job) {
  if (!["ok", "error", "disabled"].includes(job?.status)) return;
  if (job.notification?.notifiedForStatus === job.status) return;

  const notificationTitle =
    job.status === "ok" ? "调研任务完成" : job.status === "disabled" ? "调研任务未启用" : "调研任务失败";
  const notificationResult = await sendDesktopNotification({
    title: "财报雷达",
    subtitle: notificationTitle,
    message: `${researchJobNotificationTitle(job)}：${researchJobNotificationMessage(job)}`
  });
  updateResearchJob(
    job,
    {
      notification: {
        notifiedForStatus: job.status,
        at: new Date().toISOString(),
        sent: Boolean(notificationResult.sent),
        reason: notificationResult.reason || ""
      }
    },
    notificationResult.sent ? "已发送 Mac 通知" : ""
  );
}

async function finishResearchJob(job, patch = {}, message = "") {
  updateResearchJob(job, patch, message);
  await notifyResearchJobTerminalState(job);
}

async function listResearchJobs(options = {}) {
  const limit = Math.max(1, Math.min(Number.parseInt(options.limit, 10) || 100, 500));
  let names = [];
  try {
    names = await fs.readdir(CACHE_DIR);
  } catch {
    return {
      generatedAt: new Date().toISOString(),
      total: 0,
      jobs: []
    };
  }
  const jobs = [];
  for (const name of names) {
    if (!/^research-job-.+\.json$/.test(name) || name === latestResearchJobCacheName()) continue;
    const persisted = await readPersistedResearchJobCache(name);
    if (!persisted?.id) continue;
    const activeJob = RESEARCH_JOBS.get(persisted.id);
    const job = activeJob ? publicResearchJob(activeJob) : persisted;
    const time =
      Date.parse(job.updatedAt || job.createdAt || job.result?.generatedAt || "") ||
      Date.parse(persisted.updatedAt || persisted.createdAt || "") ||
      0;
    jobs.push({
      time,
      summary: researchJobSummary(job)
    });
  }
  jobs.sort((a, b) => b.time - a.time);
  return {
    generatedAt: new Date().toISOString(),
    total: jobs.length,
    jobs: jobs.slice(0, limit).map((item) => item.summary)
  };
}

function normalizeResearchJobInput(input = {}) {
  const rawUrlValue = input.urls || input.sourceUrls || "";
  const urls = parseResearchUrls(rawUrlValue);
  const text = String(input.text || input.manualText || "").trim();
  const focus = String(input.focus || input.keywords || "").trim();
  const lookbackDays = normalizeResearchLookbackDays(input.lookbackDays ?? input.timeRangeDays ?? input.days);
  const verificationMaxRounds = normalizeResearchVerificationMaxRounds(
    input.verificationMaxRounds ?? input.maxVerificationRounds ?? input.reviewLoopLimit
  );
  const timeWindow = researchTimeWindow({ lookbackDays });
  const requestedAutoDiscover =
    input.autoDiscover === true ||
    input.autoDiscover === 1 ||
    String(input.autoDiscover || "").toLowerCase() === "true";
  const autoDiscover = requestedAutoDiscover || (!urls.length && !text && !focus);
  return {
    rawUrlValue,
    urls,
    text,
    focus,
    autoDiscover,
    lookbackDays,
    verificationMaxRounds,
    timeWindow
  };
}

function normalizeResearchPlanString(value, fallback = "", maxLength = 2000) {
  const text = String(value ?? fallback ?? "").replace(/\s+/g, " ").trim();
  return text.slice(0, maxLength);
}

function normalizeResearchPlanStringArray(value, fallback = [], limit = 40) {
  const rawItems = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\r?\n/)
      : Array.isArray(fallback)
        ? fallback
        : [];
  return [...new Set(rawItems.map((item) => normalizeResearchPlanString(item, "", 600)).filter(Boolean))].slice(0, limit);
}

function normalizeResearchPlanOverride(plan, fallback = {}) {
  if (!plan || typeof plan !== "object") return fallback;
  const rawTopics = Array.isArray(plan.searchTopics) ? plan.searchTopics : fallback.searchTopics;
  const searchTopics = (Array.isArray(rawTopics) ? rawTopics : [])
    .map((topic, index) => {
      const queries = normalizeResearchQueries(
        Array.isArray(topic?.queries)
          ? topic.queries
          : typeof topic?.queries === "string"
            ? topic.queries.split(/\r?\n/)
            : [],
        RESEARCH_PLAN_QUERY_LIMIT
      );
      const expectedEvidence = normalizeResearchPlanStringArray(topic?.expectedEvidence, [], 20);
      return {
        name: normalizeResearchPlanString(topic?.name, `调研主题 ${index + 1}`, 120),
        rationale: normalizeResearchPlanString(topic?.rationale, "", 1200),
        queries,
        expectedEvidence,
        priority: normalizeResearchPlanString(topic?.priority, "中", 40)
      };
    })
    .filter((topic) => topic.name || topic.rationale || topic.queries.length || topic.expectedEvidence.length);
  if (!searchTopics.length) return fallback;
  return {
    ...fallback,
    summary: normalizeResearchPlanString(plan.summary, fallback.summary, 2000),
    researchGoal: normalizeResearchPlanString(plan.researchGoal, fallback.researchGoal, 2000),
    searchTopics,
    sourcePlan: normalizeResearchPlanStringArray(plan.sourcePlan, fallback.sourcePlan),
    validationChecklist: normalizeResearchPlanStringArray(plan.validationChecklist, fallback.validationChecklist),
    risks: normalizeResearchPlanStringArray(plan.risks, fallback.risks),
    userConfirmationQuestion: normalizeResearchPlanString(
      fallback.userConfirmationQuestion || plan.userConfirmationQuestion,
      "请确认是否按以上计划执行调研。",
      300
    )
  };
}

function invalidResearchUrlSources(rawUrlValue) {
  return researchUrlInputItems(rawUrlValue)
    .filter((item) => !normalizeResearchUrl(item))
    .slice(0, 12)
    .map((item) => ({
      type: "url",
      url: item,
      title: "无效链接",
      status: "failed",
      reason: "链接不是有效的 http/https URL",
      charCount: 0,
      textSample: ""
    }));
}

function researchPlanQueries(plan = {}) {
  const plannedQueries = (Array.isArray(plan.searchTopics) ? plan.searchTopics : [])
    .flatMap((topic) => (Array.isArray(topic?.queries) ? topic.queries : []));
  return normalizeResearchQueries(plannedQueries, RESEARCH_PLAN_QUERY_LIMIT);
}

function researchInputCanRecoverPlan(input = {}) {
  return Boolean(
    input.focus ||
      input.autoDiscover ||
      (Array.isArray(input.urls) && input.urls.length) ||
      input.text ||
      input.rawUrlValue
  );
}

function researchRecoveredPlanQueries(input = {}) {
  const focus = input.focus || (input.autoDiscover ? "近期高景气行业" : "综合资料");
  const prefix = input.timeWindow?.queryPrefix || `最近${input.lookbackDays || RESEARCH_DEFAULT_LOOKBACK_DAYS}天`;
  return normalizeResearchQueries(
    [
      `${prefix} ${focus} 景气 行业 订单 供需 上市公司`,
      `${prefix} ${focus} 财报 业绩预告 高增长 订单 合同负债`,
      `${prefix} ${focus} 新产品 新市场 客户 出货 量产`,
      `${prefix} ${focus} 产品供不应求 满产 排队 涨价 库存`,
      `${prefix} ${focus} 估值 PE PB PS PEG 低估 上市公司`,
      `${prefix} ${focus} 低估 标的 滞涨 二线龙头 估值分位 高增长`,
      `${prefix} ${focus} 同行业 估值低 高增长 订单 现金流收益率`,
      `${prefix} ${focus} 政策 招投标 项目 产业基金`,
      `${prefix} ${focus} 机构持仓 股东户数 高管增持 调研纪要`
    ],
    RESEARCH_PLAN_QUERY_LIMIT
  );
}

function buildRecoveredResearchPlan(job = {}) {
  const input = job.input || {};
  if (!researchInputCanRecoverPlan(input)) return null;
  const focus = input.focus || (input.autoDiscover ? "近期高景气行业自动发现" : "综合资料复核");
  const timeLabel = input.timeWindow?.label || `最近${input.lookbackDays || RESEARCH_DEFAULT_LOOKBACK_DAYS}天`;
  return {
    summary: `从失败任务的原始输入恢复调研计划：围绕“${focus}”在${timeLabel}窗口内继续搜索和验证。`,
    researchGoal:
      "不重新调用大模型制定计划，直接复用原任务输入生成可执行搜索计划，继续完成资料抓取、汇总、缺口验证和补证。",
    searchTopics: [
      {
        name: `${focus} 景气与标的复核`,
        priority: "高",
        rationale: "恢复失败任务的核心调研方向，覆盖行业景气、业绩增长、增长持续性、价值低估和供需瓶颈。",
        queries: researchRecoveredPlanQueries(input),
        expectedEvidence: [
          "行业景气上行、渗透率、价格、订单、库存或资本开支证据",
          "公司财报、预告、公告或 IR 中的业绩高增和持续性证据",
          "新品、新市场、客户导入、批量交付或国产替代证据",
          "满产、排队、涨价、预收/合同负债、交付周期或供给受限证据",
          "PE/PB/PS/PEG、历史分位、同业比较或现金流收益率等估值证据",
          "管理层增减持、机构持仓、股东户数、研报覆盖和调研热度证据"
        ]
      }
    ],
    sourcePlan: [
      "优先抓取公告、财报、IR/调研纪要、交易所披露、行业协会、政府/政策原文、券商数据页和可信财经媒体。",
      "搜索摘要只能作为线索，正文/PDF/公告原文优先作为强证据。",
      "近期资料优先，旧资料只能作为背景。"
    ],
    validationChecklist: [
      "行业景气、业绩涨幅、持续增长、价值低估、供不应求五项必须拆开判断。",
      "七项龙头验证必须逐项列证据：业绩高增、新产品/新市场、天花板、满产/排队/溢价、计算器测算、管理层、机构/筹码。",
      "缺证据时继续补搜，不把研报缺失等同于证据缺失。"
    ],
    risks: [
      "恢复计划来自失败任务输入，若原输入过窄，搜索覆盖会受限。",
      "无法恢复用户未保存的手工编辑计划，只能按已持久化输入继续执行。"
    ],
    userConfirmationQuestion: "是否按恢复后的计划继续调研？"
  };
}

function researchRetryPlan(job = {}) {
  if (researchPlanQueries(job.plan).length) return job.plan;
  return buildRecoveredResearchPlan(job);
}

function researchUsableSources(sources = []) {
  return sources.filter((source) => source.textSample && ["ok", "partial"].includes(source.status));
}

function researchSourceKey(source = {}) {
  return normalizeResearchUrl(source.url) || source.url || source.title || source.textSample || "";
}

function researchQueryKey(query = "") {
  return String(query || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function researchSourceFreshness(source = {}, timeWindow = {}) {
  const body = [source.title, source.textSample, source.url].filter(Boolean).join(" ");
  const currentYear = Number((timeWindow.end || new Date().toISOString()).slice(0, 4));
  const currentYearPattern = new RegExp(String(currentYear));
  const currentClues = /(最新|近期|最近|本周|本月|今年)/i;
  const yearMatches = [...body.matchAll(/\b(20\d{2})\b/g)].map((match) => Number(match[1]));
  if (currentYearPattern.test(body) || currentClues.test(body)) {
    return {
      freshnessStatus: "current",
      freshnessNote: "包含当前年度或近期线索，可参与当前窗口判断，但仍需正文证据验证。"
    };
  }
  if (yearMatches.some((year) => Number.isFinite(year) && year <= currentYear - 2)) {
    return {
      freshnessStatus: "background",
      freshnessNote: "疑似旧资料，仅可作为背景；不能单独支撑当前景气、供需或估值结论。"
    };
  }
  return {
    freshnessStatus: "unknown",
    freshnessNote: "未识别明确日期，使用时需要结合来源时间和正文上下文降级处理。"
  };
}

function annotateResearchSourceFreshness(source = {}, timeWindow = {}) {
  return {
    ...source,
    ...researchSourceFreshness(source, timeWindow)
  };
}

function verificationNeedsSupplement(verification) {
  return ["needs_more_research", "insufficient"].includes(verification?.status);
}

function verificationMissingQueries(verification, usedQueryKeys) {
  return normalizeResearchQueries(verification?.missingQueries || [], RESEARCH_VERIFICATION_QUERY_LIMIT)
    .filter((query) => !usedQueryKeys.has(researchQueryKey(query)));
}

function stringifyResearchList(value) {
  if (!value) return "";
  if (Array.isArray(value)) return value.map(stringifyResearchList).filter(Boolean).join("。");
  if (typeof value === "object") return Object.values(value).map(stringifyResearchList).filter(Boolean).join("。");
  return String(value || "");
}

function compactResearchTokens(items = [], limit = 8) {
  const seen = new Set();
  const output = [];
  for (const item of items) {
    const value = String(item || "").replace(/\s+/g, " ").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    output.push(value);
    if (output.length >= limit) break;
  }
  return output;
}

function researchTargetQueries(result = {}, limit = 8) {
  const targets = Array.isArray(result.analysis?.targets) ? result.analysis.targets : [];
  return compactResearchTokens(
    targets.flatMap((target) => {
      const symbol = String(target?.symbol || "").trim();
      const name = String(target?.name || "").trim();
      const industry = String(target?.industry || "").trim();
      const joined = [symbol, name].filter(Boolean).join(" ");
      return [joined, name, symbol, industry].filter(Boolean);
    }),
    limit
  );
}

function researchIndustryQueries(result = {}, limit = 8) {
  const analysis = result.analysis || {};
  const industries = [
    ...(Array.isArray(analysis.hotIndustries) ? analysis.hotIndustries.map((item) => item?.industry) : []),
    ...(Array.isArray(analysis.targets) ? analysis.targets.map((item) => item?.industry) : [])
  ];
  return compactResearchTokens(industries, limit);
}

function researchGapText(result = {}, verification = null) {
  const analysis = result.analysis || {};
  const coverageGaps = Array.isArray(verification?.coverage)
    ? verification.coverage.flatMap((item) => item?.gaps || [])
    : [];
  const targetGaps = Array.isArray(analysis.targets)
    ? analysis.targets.flatMap((target) => [
        ...(target?.missingEvidence || []),
        ...(target?.leaderValidation?.missingEvidence || []),
        ...(target?.leaderValidation?.redFlags || []),
        ...(Array.isArray(target?.leaderValidation?.checks)
          ? target.leaderValidation.checks.flatMap((item) => [
              item?.summary,
              ...(item?.missingEvidence || []),
              ...(item?.risks || [])
            ])
          : []),
        target?.valuationView,
        target?.growthView,
        target?.supplyDemandView
      ])
    : [];
  return stringifyResearchList([
    analysis.evidenceGaps,
    analysis.risks,
    targetGaps,
    verification?.summary,
    verification?.evidenceQuality,
    verification?.issues,
    coverageGaps
  ]);
}

function researchGapFlags(result = {}, verification = null) {
  const text = researchGapText(result, verification);
  const missingPattern = /(不足|缺少|缺口|没有|无法|不能|待验证|未提供|未获取|不均衡|偏弱|普遍不足|需要补|仍需|旧|过时|混杂)/;
  const hasGap = (axisPattern) => axisPattern.test(text) && missingPattern.test(text);
  const targets = Array.isArray(result.analysis?.targets) ? result.analysis.targets : [];
  const hotIndustries = Array.isArray(result.analysis?.hotIndustries) ? result.analysis.hotIndustries : [];
  const hasLowScore = (field, threshold = 55) =>
    targets.some((target) => Number(target?.criteriaScores?.[field]) > 0 && Number(target.criteriaScores[field]) < threshold);
  return {
    targetDiscovery:
      targets.length === 0 &&
      (hotIndustries.length > 0 || /(标的|上市公司|公司级|候选|龙头)/.test(text)),
    valuation:
      hasGap(/(估值|低估|PE|PB|PS|PEG|EV\/EBITDA|历史分位|同业|市盈率|市净率|现金流收益率)/i) ||
      hasLowScore("valuation", 60),
    policy: hasGap(/(政策|政府|监管|工信部|发改委|财政部|原文|项目清单|招标|补贴)/),
    product:
      hasGap(/(生活\/产品|产品入口|新产品|新应用|应用场景|客户|销量|出货|案例|认证|市场拓展)/) ||
      hasLowScore("growthDurability", 55),
    companyCoverage: hasGap(/(公司覆盖|覆盖不均衡|公司级|公司公告|财报|中报|年报|IR|投资者关系|调研|正文|订单落地)/),
    supplyDemand:
      hasGap(/(供不应求|供需|卖方市场|满产|交付|排产|配额|涨价|价格|库存|产能|订单)/) ||
      hasLowScore("supplyDemand", 65),
    calculator: hasGap(/(计算器|测算|市占率|份额|单价|毛利率|产能利用率|营收测算|利润测算|可量化)/),
    management: hasGap(/(管理层|高管|实控人|创始人|增持|减持|回购|股权激励|锁定期)/),
    institution: hasGap(/(机构|北向|公募|社保|股东户数|股东人数|筹码|调研频次|研报覆盖|盈利预测)/),
    freshness: hasGap(/(2024|2023|过时|旧数据|时间窗口|近期|当前|最新|背景资料)/)
  };
}

function researchGapLabels(flags = {}) {
  const labels = [];
  if (flags.targetDiscovery) labels.push("公司级候选发现");
  if (flags.valuation) labels.push("估值低估证据");
  if (flags.policy) labels.push("政策原文/项目落地证据");
  if (flags.product) labels.push("生活/产品入口证据");
  if (flags.companyCoverage) labels.push("公司级财报/IR覆盖");
  if (flags.supplyDemand) labels.push("供需硬证据");
  if (flags.calculator) labels.push("计算器测算证据");
  if (flags.management) labels.push("管理层增减持证据");
  if (flags.institution) labels.push("机构/筹码验证证据");
  if (flags.freshness) labels.push("近期性证据");
  return labels;
}

function forcedResearchGapQueries(job, result = {}, verification = null, usedQueryKeys = new Set()) {
  const flags = researchGapFlags(result, verification);
  if (!Object.values(flags).some(Boolean)) return [];
  const timeWindow = job.input?.timeWindow || {};
  const recent = timeWindow.queryPrefix || `最近${job.input?.lookbackDays || 14}天 ${new Date().toISOString().slice(0, 7)}`;
  const targetTerms = researchTargetQueries(result, 8);
  const industryTerms = researchIndustryQueries(result, 8);
  const focus = String(job.input?.focus || "").trim();
  const queries = [];

  if (flags.targetDiscovery) {
    if (focus) {
      queries.push(`${recent} ${focus} A股 美股 上市公司 产业链 龙头 业绩 订单`);
      queries.push(`${recent} ${focus} 上市公司 财报 业绩预告 投资者关系 订单 估值`);
      queries.push(`${recent} ${focus} 低估 滞涨 二线龙头 PE PB PEG 业绩增长`);
    }
    for (const industry of industryTerms.slice(0, 6)) {
      queries.push(`${recent} ${industry} 上市公司 龙头 产业链 受益标的 财报`);
      queries.push(`${recent} ${industry} A股 美股 业绩预告 订单 中标 合同负债`);
      queries.push(`${recent} ${industry} 低估 滞涨 二线龙头 PE PB PEG 同业估值`);
    }
  }

  if (flags.valuation) {
    if (focus) {
      queries.push(`${recent} ${focus} 低估 标的 PE PB PS PEG 历史分位 高增长`);
      queries.push(`${recent} ${focus} 滞涨 二线龙头 业绩增长 订单 低估`);
      queries.push(`${recent} ${focus} 估值分位 同行业 市值利润 匹配 候选`);
    }
    for (const industry of industryTerms.slice(0, 6)) {
      queries.push(`${recent} ${industry} 低估 标的 PE PB PS PEG 历史分位 高增长`);
      queries.push(`${recent} ${industry} 滞涨 二线龙头 业绩增长 订单 低估`);
      queries.push(`${recent} ${industry} 估值分位 同行业 市值利润 匹配 候选`);
      queries.push(`${recent} ${industry} 现金流收益率 低估 标的 同业比较`);
    }
    for (const target of targetTerms.slice(0, 6)) {
      queries.push(`${recent} ${target} PE PB PS PEG 历史分位 同业估值 低估`);
      queries.push(`${recent} ${target} 市值 净利润 现金流收益率 估值 同行业 比较`);
      queries.push(`${recent} ${target} 东方财富 同花顺 雪球 估值 市盈率 市净率 市销率`);
    }
  }

  if (flags.policy) {
    for (const industry of industryTerms.slice(0, 5)) {
      queries.push(`${recent} ${industry} 政策 原文 工信部 发改委 财政部 通知 项目清单`);
      queries.push(`${recent} ${industry} 招标 补贴 项目建设 主管部门 原文`);
    }
  }

  if (flags.product) {
    for (const industry of industryTerms.slice(0, 5)) {
      queries.push(`${recent} ${industry} 新产品 新应用 客户案例 销量 出货量 市场拓展`);
    }
    for (const target of targetTerms.slice(0, 6)) {
      queries.push(`${recent} ${target} 新产品 新应用 客户认证 出货量 应用场景`);
    }
  }

  if (flags.companyCoverage) {
    for (const target of targetTerms.slice(0, 8)) {
      queries.push(`${recent} ${target} 中报 业绩预告 财报 调研纪要 投资者关系 公告 订单`);
      queries.push(`${recent} ${target} 业绩说明会 交流纪要 现金流 毛利率 合同负债 存货`);
      queries.push(`${recent} ${target} 交易所 巨潮 公告 投资者关系 产能 客户 价格`);
    }
  }

  if (flags.supplyDemand) {
    for (const target of targetTerms.slice(0, 8)) {
      queries.push(`${recent} ${target} 订单饱满 供不应求 满产 交付周期 涨价 库存 产能利用率`);
      queries.push(`${recent} ${target} 公告 调研 交流纪要 客户认证 订单 产能 价格`);
    }
    for (const industry of industryTerms.slice(0, 5)) {
      queries.push(`${recent} ${industry} 价格指数 库存 供需 出货量 订单 产能利用率`);
      queries.push(`${recent} ${industry} 行业协会 数据 价格 库存 产能 出货 景气`);
    }
  }

  if (flags.calculator) {
    for (const target of targetTerms.slice(0, 6)) {
      queries.push(`${recent} ${target} 市占率 单价 毛利率 产能利用率 订单 测算`);
      queries.push(`${recent} ${target} 收入拆分 产品价格 客户 产能 利润测算`);
    }
    for (const industry of industryTerms.slice(0, 4)) {
      queries.push(`${recent} ${industry} 渗透率 市场空间 单价 毛利率 行业测算`);
    }
  }

  if (flags.management) {
    for (const target of targetTerms.slice(0, 8)) {
      queries.push(`${recent} ${target} 高管 增持 减持 回购 股权激励 实控人 公告`);
      queries.push(`${recent} ${target} 董监高 持股变动 减持计划 增持计划 交易所 公告`);
    }
  }

  if (flags.institution) {
    for (const target of targetTerms.slice(0, 8)) {
      queries.push(`${recent} ${target} 北向 公募 社保 持仓 股东户数 机构调研 研报覆盖`);
      queries.push(`${recent} ${target} 盈利预测 上调 机构覆盖 调研频次 股东人数`);
    }
  }

  if (flags.freshness) {
    for (const item of [...targetTerms.slice(0, 5), ...industryTerms.slice(0, 4)]) {
      queries.push(`${recent} ${item} 最新 2026 订单 收入 利润 景气`);
    }
  }

  return normalizeResearchQueries(queries, RESEARCH_FORCED_GAP_QUERY_LIMIT)
    .filter((query) => !usedQueryKeys.has(researchQueryKey(query)));
}

function enforceResearchVerificationGaps(job, result = {}, verification = null, usedQueryKeys = new Set()) {
  if (verification?.status !== "pass") return verification;
  const labels = researchGapLabels(researchGapFlags(result, verification));
  if (!labels.length) return verification;
  const missingQueries = forcedResearchGapQueries(job, result, verification, usedQueryKeys);
  return {
    ...verification,
    status: "needs_more_research",
    summary: `${verification.summary || "验证基本完成"}；但系统仍识别出${labels.join("、")}缺口，不能直接判定通过。`,
    issues: [
      ...(Array.isArray(verification.issues) ? verification.issues : []),
      `系统强制质检仍发现缺口：${labels.join("、")}。`
    ],
    missingQueries: normalizeResearchQueries(
      [...(Array.isArray(verification.missingQueries) ? verification.missingQueries : []), ...missingQueries],
      RESEARCH_VERIFICATION_QUERY_LIMIT
    ),
    recommendation: verification.recommendation || "继续补充证据后再升级结论。"
  };
}

function mergeResearchMaterials(baseMaterials, extraMaterials) {
  const sources = uniqueResearchSources([...(baseMaterials.sources || []), ...(extraMaterials.sources || [])]);
  return {
    ...baseMaterials,
    sources,
    searches: [...(baseMaterials.searches || []), ...(extraMaterials.searches || [])],
    discoveredSourceCount:
      (baseMaterials.discoveredSourceCount || 0) + (extraMaterials.discoveredSourceCount || 0),
    usableSources: researchUsableSources(sources)
  };
}

function finalResearchVerificationMessage(verification, supplementRounds, stopReason, roundLimit) {
  if (verification?.status === "pass") {
    return supplementRounds
      ? `完成：第 ${supplementRounds} 轮补搜后验证通过`
      : "完成：验证通过";
  }
  if (stopReason === "no_missing_queries") {
    return "停止补搜：验证仍未通过，但质检没有给出新的可执行补搜查询";
  }
  if (stopReason === "round_limit") {
    return `停止补搜：已达到 ${roundLimit} 轮补搜上限，仍有待验证事项`;
  }
  if (stopReason === "forced_gap") {
    return "停止补搜：系统强制质检仍发现证据缺口，结果按待验证返回";
  }
  return "停止补搜：资料仍不足，结果按待验证返回";
}

function buildResearchPlanContext(input, options = {}) {
  const normalized = normalizeResearchJobInput(input);
  return {
    generatedAt: new Date().toISOString(),
    task: "为调研雷达生成可执行多源调研计划，等待用户确认后再搜索和分析",
    input: {
      focus: normalized.focus,
      autoDiscover: normalized.autoDiscover,
      lookbackDays: normalized.lookbackDays,
      timeWindow: normalized.timeWindow,
      urlCount: normalized.urls.length,
      urls: normalized.urls,
      hasManualText: Boolean(normalized.text),
      manualTextSample: trimResearchText(normalized.text, 1200)
    },
    investigationFramework: RESEARCH_DIRECTION_FRAMEWORK,
    idealResearchDirection: [
      "从生活/产品入口观察新业态、新产品、新应用场景是否持续出现。",
      "从财报、调研、交流、投研、券商个股/行业数据、行业数据库和交易所公告观察行业是否处于景气上行、拐点或爆满。",
      "从新闻/政策入口观察政策扶持、产业建设和公司发展是否共振。",
      "优先寻找持续高成长、持续出新品、持续拓市场、产品出现新应用场景、符合产业趋势且供不应求/卖方市场的公司。",
      "高景气龙头如果估值已充分反映，只能作为产业锚或观察标的；必须继续寻找同赛道中估值分位较低、滞涨、业绩开始加速且仍有订单/供需证据的低估候选。",
      "赛道层先验证渗透率 5%-25% 甜蜜点、技术/市场/需求/价格四类拐点和赛道红线。",
      "细分层优先寻找供给扩张慢、认证壁垒高、需求刚性、可量化测算的瓶颈环节。",
      "最终推荐标的需要按行业景气、业绩涨幅、增长持续性、估值低估、供不应求五项拆开评分，并额外按七项龙头验证逐条给证据：业绩超高增速、新产品/新市场、大天花板、满产/排队/溢价、计算器测算、管理层验证、机构/筹码验证；缺证据必须安排补搜。"
    ],
    marketPulse: options.marketPulse || null,
    sourceRules: [
      "如果 marketPulse 存在，必须先从最近市场脉冲资料中提炼热点行业和主题，再生成 searchTopics；不要用固定行业名单替代联网线索。",
      "优先搜索多源资料：公司公告/财报/IR、交易所/SEC/巨潮、券商个股数据、券商行业数据、行业协会、政府统计、政策原文、招投标/项目建设和可信财经媒体；券商研报只是其中一种来源。",
      "搜索查询要可执行、具体、覆盖行业词、时间范围和证据方向。",
      "计划里必须安排用于验证推荐标的的搜索：业绩高增、订单/供需/价格/产能、估值低估/同业估值、增长持续性、管理层增减持、机构持仓/股东户数/研报覆盖。",
      "计划里必须安排低估候选补搜：围绕高景气行业搜索低估、滞涨、二线龙头、估值分位、PE/PB/PS/PEG、同业比较、现金流收益率和市值利润匹配，避免只返回已经充分定价的热门龙头。",
      "估值、供需、行业景气、政策和公司级验证不能因为没有研报就判缺失；必须先尝试用公告、券商数据页、行业数据库、政府/协会、财经新闻等替代来源补证。",
      "计划里必须安排近期补证；2024/2023 资料只能作为背景，不应替代当前窗口内的政策、供需、估值和公司级证据。",
      "后续执行阶段会抓取正文/PDF；搜索摘要只能作为线索，不能作为强证据。"
    ],
    previousPlan: options.previousPlan || null,
    userFeedback: options.feedback || ""
  };
}

async function collectResearchMaterials(input = {}, force = false, options = {}) {
  const normalized = normalizeResearchJobInput(input);
  const { rawUrlValue, urls, text, focus, autoDiscover, lookbackDays, timeWindow } = normalized;
  const urlSources = [
    ...invalidResearchUrlSources(rawUrlValue),
    ...(await mapLimit(urls, 3, (url) => fetchResearchUrlSource(url, force)))
  ];
  const manualSource = text
    ? [
        {
          type: "manual",
          url: "",
          title: "手动粘贴资料",
          status: "ok",
          reason: "",
          sourceKind: "手动正文",
          impactScore: null,
          impactReasons: [],
          charCount: text.length,
          textSample: trimResearchText(text)
        }
      ]
    : [];

  const focusedDiscovery = Boolean(focus || options.queries?.length);
  const discoveryResultLimit = focusedDiscovery
    ? RESEARCH_DISCOVERY_RESULT_LIMIT
    : Math.min(RESEARCH_DISCOVERY_RESULT_LIMIT, 12);
  const discoveryFetchLimit = focusedDiscovery
    ? RESEARCH_DISCOVERY_FETCH_LIMIT
    : Math.min(RESEARCH_DISCOVERY_FETCH_LIMIT, 4);
  const searchPayload = await fetchResearchSearchSources(focus, force, {
    autoDiscover: true,
    limit: autoDiscover || options.queries?.length ? discoveryResultLimit : 10,
    queries: options.queries,
    queryLimit: options.queryLimit || RESEARCH_PLAN_QUERY_LIMIT,
    lookbackDays,
    timeWindow
  });
  const discoveredCandidates = searchPayload.sources
    .filter((source) => normalizeResearchUrl(source.url))
    .slice(0, discoveryFetchLimit);
  const discoveredUrlSources = await mapLimit(discoveredCandidates, 3, (source) =>
    fetchResearchUrlSource(source.url, force, {
      type: "discovered-url",
      sourceKind: "自动发现正文",
      title: source.title,
      impactScore: source.impactScore,
      impactReasons: source.impactReasons
    })
  );
  const sources = [...urlSources, ...discoveredUrlSources, ...manualSource, ...searchPayload.sources]
    .map((source) => annotateResearchSourceFreshness(source, timeWindow));
  const usableSources = sources.filter((source) => source.textSample && ["ok", "partial"].includes(source.status));
  return {
    ...normalized,
    inputHash: hashKey(JSON.stringify(stableAnalysisInputForHash({ urls, text, focus, autoDiscover, lookbackDays, queries: options.queries || [] }))),
    sources,
    usableSources,
    searches: searchPayload.searches || [],
    discoveredSourceCount: discoveredUrlSources.length
  };
}

function uniqueResearchSources(sources = []) {
  const seen = new Set();
  const output = [];
  for (const source of sources) {
    const key = normalizeResearchUrl(source.url) || source.url || source.title || source.textSample;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    output.push(source);
  }
  return output;
}

function buildResearchVerificationContext(job, result, verificationAttempt = 0) {
  return {
    generatedAt: new Date().toISOString(),
    task: "验证调研雷达输出是否兑现用户确认的多源调研计划",
    verificationAttempt,
    input: {
      focus: job.input?.focus || "",
      autoDiscover: Boolean(job.input?.autoDiscover),
      urls: job.input?.urls || "",
      lookbackDays: job.input?.lookbackDays || null,
      timeWindow: job.input?.timeWindow || null
    },
    plan: job.plan || null,
    investigationFramework: RESEARCH_DIRECTION_FRAMEWORK,
    analysis: result.analysis || null,
    sources: (result.sources || []).map((source) => ({
      type: source.type || "",
      title: source.title || "",
      url: source.url || "",
      status: source.status || "",
      sourceKind: source.sourceKind || "",
      freshnessStatus: source.freshnessStatus || "",
      freshnessNote: source.freshnessNote || "",
      impactScore: source.impactScore == null ? null : source.impactScore,
      impactReasons: Array.isArray(source.impactReasons) ? source.impactReasons : [],
      textSample: trimResearchText(source.textSample || "", 1200)
    })),
    searches: (result.searches || []).map((search) => ({
      query: search.query || "",
      resultCount: Array.isArray(search.results) ? search.results.length : 0,
      error: search.error || ""
    })),
    qualityRules: [
      "正文和 PDF 证据优先，搜索摘要只能作为待验证线索。",
      "timeWindow 之外、尤其只出现 2024/2023 且没有 2026 更新的资料，只能作为背景，不能支撑当前景气或低估结论。",
      "需要覆盖生活/产品、专业数据、新闻/政策三条调研入口；专业数据既包括研报，也包括公告、财报、券商个股/行业数据、行业数据库和交易所披露。",
      "必须标出证据缺口、反证、行业风险、标的风险和后续跟踪项。",
      "推荐标的必须逐项验证：行业景气、业绩涨幅大、预计持续增长、价值低估、产品供不应求；不能把需求增加直接等同供不应求。",
      "推荐标的还必须按七项龙头验证给出证据：业绩超高增速、新产品/新市场/决定性利好、大天花板、满产/排队/溢价、计算器测算、管理层验证、机构/筹码验证。",
      "七项验证缺失时，必须在 missingQueries 指明下一轮要查的公告、财报、调研纪要、行业价格/库存、估值、管理层增减持或机构持仓来源。",
      "估值、政策原文、产品/客户数据、公司级财报/IR、供需硬证据任一关键项仍缺失时，status 不应为 pass，应在 missingQueries 给出跨来源补搜，而不是只要求补研报。",
      "如果资料不足以支撑结论，应给出 missingQueries 继续补搜。"
    ]
  };
}

async function runResearchAnalysisWithMaterials(job, materials, plan) {
  const generatedAt = new Date().toISOString();
  if (!materials.usableSources.length) {
    return {
      status: "error",
      provider: ANALYSIS_PROVIDER,
      generatedAt,
      inputHash: materials.inputHash,
      autoDiscover: materials.autoDiscover,
      sources: materials.sources,
      searches: materials.searches,
      message: "没有可分析的正文或搜索摘要。请确认计划后补充公告、财报、IR、券商数据、行业数据、政策新闻或研报链接，或缩小研究主题。"
    };
  }
  const context = buildResearchAnalysisContext(
    {
      urls: materials.urls,
      text: materials.text,
      focus: materials.focus,
      autoDiscover: materials.autoDiscover,
      lookbackDays: materials.lookbackDays,
      timeWindow: materials.timeWindow,
      plan
    },
    materials.sources,
    materials.searches
  );
  const providerResult = await callConfiguredResearchAnalysisProvider(context);
  if (providerResult.disabled) {
    return {
      status: "disabled",
      provider: ANALYSIS_PROVIDER,
      generatedAt,
      inputHash: materials.inputHash,
      autoDiscover: materials.autoDiscover,
      sources: materials.sources,
      searches: materials.searches,
      message: providerResult.message,
      setup: providerResult.setup
    };
  }
  return {
    status: "ok",
    provider: providerResult.provider,
    model: providerResult.model,
    generatedAt,
    inputHash: materials.inputHash,
    focus: materials.focus,
    autoDiscover: materials.autoDiscover,
    sourceCount: materials.sources.length,
    usableSourceCount: materials.usableSources.length,
    discoveredSourceCount: materials.discoveredSourceCount,
    discoveryNote: "系统按用户确认的调研计划搜索多源资料；影响力分是来源权威、近期性、专业/数据特征、搜索排序和主题命中度的代理分，真实阅读量通常不可得。",
    sources: materials.sources,
    searches: materials.searches,
    analysis: providerResult.analysis,
    cache: "fresh"
  };
}

async function runResearchPlanningJob(job) {
  try {
    updateResearchJob(job, { status: "planning", stage: "plan" }, "生成调研计划");
    const normalized = normalizeResearchJobInput(job.input);
    let marketPulse = null;
    if (normalized.autoDiscover && !normalized.urls.length && !normalized.text && !normalized.focus) {
      updateResearchJob(
        job,
        { status: "planning", stage: "market-pulse" },
        `联网扫描${normalized.timeWindow.label}市场脉冲资料`
      );
      marketPulse = await fetchResearchMarketPulseSources(job.force, {
        lookbackDays: normalized.lookbackDays,
        timeWindow: normalized.timeWindow
      });
      updateResearchJob(
        job,
        {
          status: "planning",
          stage: "plan",
          marketPulse
        },
        `市场脉冲完成：${marketPulse.sources.length} 条线索，交给大模型生成动态调研计划`
      );
    }
    const providerResult = await callConfiguredResearchPlanProvider(
      buildResearchPlanContext(job.input, {
        previousPlan: job.plan || null,
        feedback: job.planFeedback || "",
        marketPulse
      })
    );
    if (providerResult.disabled) {
      updateResearchJob(
        job,
        {
          status: "disabled",
          stage: "plan",
          provider: ANALYSIS_PROVIDER,
          message: providerResult.message,
          setup: providerResult.setup
        },
        "计划生成未启用"
      );
      return;
    }
    updateResearchJob(
      job,
      {
        status: "awaiting_approval",
        stage: "approval",
        provider: providerResult.provider,
        model: providerResult.model,
        plan: providerResult.plan
      },
      "等待确认调研计划"
    );
  } catch (error) {
    updateResearchJob(job, { status: "error", stage: "plan", message: error.message }, `计划生成失败：${error.message}`);
  }
}

async function runApprovedResearchJob(job) {
  try {
    const verificationRoundLimit = normalizeResearchVerificationMaxRounds(job.input?.verificationMaxRounds);
    updateResearchJob(job, { status: "running", stage: "search" }, "按计划搜索和抓取资料");
    const plannedQueries = researchPlanQueries(job.plan);
    let materials = await collectResearchMaterials(job.input, job.force, {
      queries: plannedQueries,
      queryLimit: RESEARCH_PLAN_QUERY_LIMIT
    });
    updateResearchJob(
      job,
      {
        sources: materials.sources,
        searches: materials.searches
      },
      `资料抓取完成：${materials.usableSources.length}/${materials.sources.length} 个来源可用`
    );
    updateResearchJob(job, { status: "running", stage: "analysis" }, "调用大模型汇总资料");
    let result = await runResearchAnalysisWithMaterials(job, materials, job.plan);
    if (result.status !== "ok") {
      await finishResearchJob(
        job,
        { status: result.status, stage: "analysis", result, message: result.message },
        result.message || "分析未完成"
      );
      return;
    }

    updateResearchJob(job, { status: "verifying", stage: "verification", result }, "验证证据覆盖和缺口");
    let verificationProvider = await callConfiguredResearchVerificationProvider(
      buildResearchVerificationContext(job, result, 0)
    );
    if (verificationProvider.disabled) {
      await finishResearchJob(
        job,
        {
          status: "disabled",
          stage: "verification",
          result,
          message: verificationProvider.message,
          setup: verificationProvider.setup
        },
        "验证未启用"
      );
      return;
    }
    const supplementRounds = [];
    const usedSupplementQueryKeys = new Set();
    let verification = enforceResearchVerificationGaps(
      job,
      result,
      verificationProvider.verification,
      usedSupplementQueryKeys
    );
    let supplementAttempt = 0;
    let stopReason = verification?.status === "pass" ? "pass" : verification?.status || "unknown";
    while (supplementAttempt < verificationRoundLimit) {
      verification = enforceResearchVerificationGaps(job, result, verification, usedSupplementQueryKeys);
      const explicitQueries = verificationMissingQueries(verification, usedSupplementQueryKeys);
      const forcedQueries = forcedResearchGapQueries(job, result, verification, usedSupplementQueryKeys);
      const missingQueries = normalizeResearchQueries(
        [...explicitQueries, ...forcedQueries],
        RESEARCH_VERIFICATION_QUERY_LIMIT
      );
      if (!verificationNeedsSupplement(verification) && !forcedQueries.length) {
        stopReason = "pass";
        break;
      }
      if (!missingQueries.length) {
        stopReason = "no_missing_queries";
        updateResearchJob(
          job,
          { status: "verifying", stage: "verification", result, verification },
          "验证仍需补充，但没有新的可执行补搜查询"
        );
        break;
      }
      missingQueries.forEach((query) => usedSupplementQueryKeys.add(researchQueryKey(query)));
      supplementAttempt += 1;
      updateResearchJob(
        job,
        { status: "running", stage: "supplement", verification },
        `第 ${supplementAttempt}/${verificationRoundLimit} 轮补搜：${missingQueries.length} 个查询${
          forcedQueries.length ? "（含系统强制证据缺口）" : ""
        }`
      );
      const previousSourceKeys = new Set((materials.sources || []).map(researchSourceKey).filter(Boolean));
      const previousUsableCount = materials.usableSources.length;
      const extraMaterials = await collectResearchMaterials(job.input, true, {
        queries: missingQueries,
        queryLimit: RESEARCH_VERIFICATION_QUERY_LIMIT
      });
      materials = mergeResearchMaterials(materials, extraMaterials);
      const addedSources = materials.sources.filter((source) => {
        const key = researchSourceKey(source);
        return key && !previousSourceKeys.has(key);
      }).length;
      const addedUsableSources = Math.max(0, materials.usableSources.length - previousUsableCount);
      supplementRounds.push({
        round: supplementAttempt,
        queries: missingQueries,
        addedSources,
        addedUsableSources,
        sourceCount: materials.sources.length,
        usableSourceCount: materials.usableSources.length
      });
      updateResearchJob(
        job,
        {
          status: "running",
          stage: "analysis",
          sources: materials.sources,
          searches: materials.searches,
          supplementRounds
        },
        `第 ${supplementAttempt} 轮补搜完成：新增 ${addedSources} 个来源，可用 ${materials.usableSources.length}/${materials.sources.length}`
      );
      result = await runResearchAnalysisWithMaterials(job, materials, job.plan);
      if (result.status !== "ok") {
        await finishResearchJob(
          job,
          { status: result.status, stage: "analysis", result, message: result.message },
          result.message || "补充分析未完成"
        );
        return;
      }
      updateResearchJob(
        job,
        { status: "verifying", stage: "verification", result, supplementRounds },
        `第 ${supplementAttempt} 轮补搜后重新验证`
      );
      verificationProvider = await callConfiguredResearchVerificationProvider(
        buildResearchVerificationContext(job, result, supplementAttempt)
      );
      if (verificationProvider.disabled) {
        await finishResearchJob(
          job,
          {
            status: "disabled",
            stage: "verification",
            result,
            message: verificationProvider.message,
            setup: verificationProvider.setup
          },
          "验证未启用"
        );
        return;
      }
      verification = enforceResearchVerificationGaps(
        job,
        result,
        verificationProvider.verification || verification,
        usedSupplementQueryKeys
      );
      stopReason = verification?.status === "pass" ? "pass" : "needs_more_research";
    }
    if (verificationNeedsSupplement(verification) && supplementAttempt >= verificationRoundLimit) {
      stopReason = "round_limit";
    }
    const enforcedVerification = enforceResearchVerificationGaps(job, result, verification, usedSupplementQueryKeys);
    if (enforcedVerification?.status !== verification?.status && verification?.status === "pass") {
      stopReason = "forced_gap";
      verification = enforcedVerification;
    }

    const cacheInput = {
      input: job.input,
      plan: job.plan,
      analysisInputHash: result.inputHash
    };
    const cacheName = `llm-research-agent-v1-${ANALYSIS_PROVIDER}-${hashKey(JSON.stringify(stableAnalysisInputForHash(cacheInput)))}.json`;
    const finalPayload = {
      ...result,
      plan: job.plan,
      verification,
      supplementRounds,
      verificationRoundLimit,
      verificationStopReason: stopReason,
      jobId: job.id
    };
    await writeCache(cacheName, finalPayload);
    await finishResearchJob(
      job,
      {
        status: "ok",
        stage: "done",
        result: finalPayload,
        verification,
        cacheName
      },
      finalResearchVerificationMessage(verification, supplementAttempt, stopReason, verificationRoundLimit)
    );
  } catch (error) {
    await finishResearchJob(
      job,
      { status: "error", stage: job.stage || "run", message: error.message },
      `任务失败：${error.message}`
    );
  }
}

async function createResearchJob(input = {}, force = false) {
  const normalizedInput = normalizeResearchJobInput(input);
  const job = {
    id: researchJobId(),
    kind: "research-job",
    status: "planning",
    stage: "plan",
    input: normalizedInput,
    force,
    provider: ANALYSIS_PROVIDER,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    events: []
  };
  RESEARCH_JOBS.set(job.id, job);
  updateResearchJob(job, {}, "创建多源调研任务");
  job.promise = runResearchPlanningJob(job);
  return publicResearchJob(job);
}

async function getResearchJob(id) {
  const job = await loadResearchJob(id);
  if (!job) return null;
  return publicResearchJob(job);
}

async function getLatestResearchJob() {
  const cachedLatest = await readPersistedResearchJobCache(latestResearchJobCacheName());
  let job = null;
  if (cachedLatest?.id) {
    job = RESEARCH_JOBS.get(cachedLatest.id) || cachedLatest;
  }
  if (!job) {
    job = await scanLatestPersistedResearchJob();
  }
  if (!job?.id) return null;
  if (RESEARCH_JOBS.has(job.id)) {
    return {
      ...publicResearchJob(RESEARCH_JOBS.get(job.id)),
      cache: "latest"
    };
  }
  if (researchJobIsActive(job.status)) {
    markInterruptedResearchJob(job);
    writeCache(researchJobCacheName(job.id), publicResearchJob(job)).catch(() => {});
    writeCache(latestResearchJobCacheName(), publicResearchJob(job)).catch(() => {});
  }
  RESEARCH_JOBS.set(job.id, job);
  return {
    ...publicResearchJob(job),
    cache: "latest"
  };
}

async function approveResearchJob(id, planOverride = null) {
  const job = await loadResearchJob(id);
  if (!job) return null;
  if (job.status !== "awaiting_approval") {
    return publicResearchJob(job);
  }
  let editedPlan = normalizeResearchPlanOverride(planOverride, job.plan);
  if (!researchPlanQueries(editedPlan).length && researchPlanQueries(job.plan).length) {
    editedPlan = job.plan;
  }
  updateResearchJob(
    job,
    { status: "running", stage: "search", approvedAt: new Date().toISOString(), plan: editedPlan },
    planOverride ? "用户确认编辑后的计划，开始执行" : "用户确认计划，开始执行"
  );
  job.promise = runApprovedResearchJob(job);
  return publicResearchJob(job);
}

async function retryResearchJob(id) {
  const job = await loadResearchJob(id);
  if (!job) return null;
  if (researchJobIsActive(job.status)) {
    return publicResearchJob(job);
  }
  if (!["ok", "error", "disabled"].includes(job.status)) {
    return publicResearchJob(job);
  }
  const wasCompleted = job.status === "ok";
  const hadReusablePlan = researchPlanQueries(job.plan).length > 0;
  const retryPlan = researchRetryPlan(job);
  if (!researchPlanQueries(retryPlan).length) {
    updateResearchJob(job, { message: "没有可复用的计划或原始输入，请重新制定计划。" }, "重试失败：缺少可复用计划");
    return publicResearchJob(job);
  }
  updateResearchJob(
    job,
    {
      status: "running",
      stage: "search",
      message: "",
      plan: retryPlan,
      result: null,
      verification: null,
      retryStartedAt: new Date().toISOString()
    },
    wasCompleted
      ? "沿用已确认计划补搜并重新分析"
      : hadReusablePlan
        ? "沿用已确认计划重试任务"
        : "从原始输入恢复计划并重试任务"
  );
  job.promise = runApprovedResearchJob(job);
  return publicResearchJob(job);
}

async function reviseResearchJob(id, feedback = "") {
  const job = await loadResearchJob(id);
  if (!job) return null;
  if (!["awaiting_approval", "error"].includes(job.status)) {
    return publicResearchJob(job);
  }
  updateResearchJob(
    job,
    {
      status: "planning",
      stage: "plan",
      planFeedback: String(feedback || "").trim()
    },
    feedback ? "根据反馈重做调研计划" : "重新生成调研计划"
  );
  job.promise = runResearchPlanningJob(job);
  return publicResearchJob(job);
}

module.exports = {
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  retryResearchJob,
  reviseResearchJob
};
