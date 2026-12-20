const MIN_PEER_COUNT = 8;
const { auditedTemplateOverride } = require("./valuationOverrides");

const METRICS = {
  peTtm: { label: "PE", quoteKey: "peTtm", max: 1000 },
  pbMrq: { label: "PB", quoteKey: "pbMrq", max: 100 },
  psTtm: { label: "PS", quoteKey: "psTtm", max: 200 }
};

const TEMPLATES = {
  bank: {
    label: "银行 PB-ROE",
    methods: ["PB", "ROE"],
    weights: { pbMrq: 0.8, peTtm: 0.2 },
    quality: "roe",
    positiveCap: 10
  },
  insurance: {
    label: "保险资产型",
    methods: ["PB", "PE（辅助）"],
    weights: { pbMrq: 0.7, peTtm: 0.3 },
    positiveCap: 6,
    confidencePenalty: 1,
    caveat: "缺少内含价值数据，当前仅作 PB/PE 代理估值"
  },
  broker: {
    label: "券商周期 PB-PE",
    methods: ["PB", "正常化PE"],
    weights: { pbMrq: 0.6, peTtm: 0.4 },
    positiveCap: 8,
    caveat: "券商利润受市场周期影响，低PE正向加分受限"
  },
  cyclical: {
    label: "强周期 PB-PS",
    methods: ["PB", "PS", "PE（弱权重）"],
    weights: { pbMrq: 0.5, psTtm: 0.3, peTtm: 0.2 },
    positiveCap: 6,
    caveat: "缺少中周期利润，静态低PE不视为充分低估"
  },
  assetHeavy: {
    label: "重资产 PB-PS",
    methods: ["PB", "PS", "PE（辅助）"],
    weights: { pbMrq: 0.55, psTtm: 0.25, peTtm: 0.2 },
    positiveCap: 8,
    caveat: "缺少净负债和EBITDA，当前为轻量代理估值"
  },
  distributor: {
    label: "电子元器件分销 PE-PB",
    methods: ["PE", "PB", "现金转换（待补）"],
    weights: { peTtm: 0.7, pbMrq: 0.3 },
    positiveCap: 3,
    confidencePenalty: 1,
    caveat: "分销业务PS天然偏低，不参与正向加分；缺少存货周转和现金转换校验"
  },
  semiconductorDesign: {
    label: "芯片设计 PE-PS",
    methods: ["PE", "PS", "PEG（待补）"],
    weights: { peTtm: 0.55, psTtm: 0.45 },
    positiveCap: 8,
    caveat: "当前未引入研发资本化、产品周期和PEG，仅作同行横向比较"
  },
  memoryCycle: {
    label: "存储周期 PB-PE",
    methods: ["PB", "正常化PE", "PS（辅助）"],
    weights: { pbMrq: 0.5, peTtm: 0.3, psTtm: 0.2 },
    positiveCap: 4,
    caveat: "存储价格与库存周期可能放大当期利润，低PE正向加分受限"
  },
  semiconductorMaterials: {
    label: "半导体材料 PE-PB-PS",
    methods: ["PE", "PB", "PS"],
    weights: { peTtm: 0.5, pbMrq: 0.3, psTtm: 0.2 },
    positiveCap: 6,
    caveat: "材料品类和下游认证周期差异较大，当前仍为轻量同行比较"
  },
  semiconductorPackaging: {
    label: "半导体封测 PE-PS",
    methods: ["PE", "EV/EBITDA（待补）", "PS（辅助）"],
    weights: { peTtm: 0.7, psTtm: 0.3 },
    positiveCap: 6,
    confidencePenalty: 1,
    caveat: "缺少净负债、折旧和产能利用率，PS仅作为EV/EBITDA的批量代理"
  },
  semiconductorEquipment: {
    label: "半导体设备 PE-PS",
    methods: ["PE", "PS", "订单覆盖（待补）"],
    weights: { peTtm: 0.65, psTtm: 0.35 },
    positiveCap: 6,
    caveat: "缺少在手订单、验收节奏和国产化份额校验"
  },
  broadSemiconductor: {
    label: "半导体（宽口径）",
    methods: ["PE", "PS"],
    weights: { peTtm: 0.6, psTtm: 0.4 },
    positiveCap: 4,
    confidencePenalty: 1,
    caveat: "行业标签尚未细分到设计、制造、封测、设备或材料，正向加分受限"
  },
  broadElectronics: {
    label: "其他电子（宽口径）",
    methods: ["PE", "PB", "PS（辅助）"],
    weights: { peTtm: 0.6, pbMrq: 0.3, psTtm: 0.1 },
    positiveCap: 3,
    confidencePenalty: 1,
    caveat: "行业标签范围较粗，正向加分受限"
  },
  batteryMaterials: {
    label: "电池材料 PB-PS-PE",
    methods: ["PB", "PS", "正常化PE"],
    weights: { pbMrq: 0.45, psTtm: 0.3, peTtm: 0.25 },
    positiveCap: 5,
    caveat: "材料价格和库存周期会影响当期利润，静态低PE不视为充分低估"
  },
  batteryEquipment: {
    label: "锂电设备 PE-PS",
    methods: ["PE", "PS", "订单覆盖（待补）"],
    weights: { peTtm: 0.65, psTtm: 0.35 },
    positiveCap: 6,
    caveat: "缺少在手订单、验收和客户集中度校验"
  },
  batterySystems: {
    label: "电池系统 PE-PB-PS",
    methods: ["PE", "PB", "PS"],
    weights: { peTtm: 0.5, pbMrq: 0.3, psTtm: 0.2 },
    positiveCap: 6,
    caveat: "缺少产能利用率、单位盈利和质保负债校验"
  },
  batteryComponents: {
    label: "电池零部件 PE-PB",
    methods: ["PE", "PB", "PS（辅助）"],
    weights: { peTtm: 0.6, pbMrq: 0.3, psTtm: 0.1 },
    positiveCap: 6
  },
  industrialEquipment: {
    label: "工业设备 PE-PB-PS",
    methods: ["PE", "PB", "PS（辅助）"],
    weights: { peTtm: 0.55, pbMrq: 0.3, psTtm: 0.15 },
    positiveCap: 6,
    caveat: "设备订单和验收具有周期性，缺少订单覆盖时正向加分受限"
  },
  defense: {
    label: "军工装备 PE-PB",
    methods: ["PE", "PB", "订单覆盖（待补）"],
    weights: { peTtm: 0.65, pbMrq: 0.35 },
    positiveCap: 5,
    caveat: "订单确认与收入节奏错配，缺少订单覆盖时正向加分受限"
  },
  opticalCommunication: {
    label: "光模块 PE-PS",
    methods: ["PE", "PS", "增速持续性（待补）"],
    weights: { peTtm: 0.6, psTtm: 0.4 },
    positiveCap: 6
  },
  maturePharma: {
    label: "成熟药企 PE-PS",
    methods: ["PE", "DCF（待补）", "PS（辅助）"],
    weights: { peTtm: 0.75, psTtm: 0.25 },
    positiveCap: 5,
    confidencePenalty: 1,
    caveat: "化学制药行业标签可能混入创新药；未识别管线价值时正向加分受限"
  },
  croServices: {
    label: "CRO PE-PS代理",
    methods: ["PE", "EV/EBITDA（待补）", "DCF（待补）", "PS（弱辅助）"],
    weights: { peTtm: 0.8, psTtm: 0.2 },
    requiredMetric: "peTtm",
    positiveCap: 5,
    confidencePenalty: 1,
    caveat: "缺少在手订单、人员利用率、客户集中度和EV/EBITDA，PS仅作弱辅助"
  },
  cdmoServices: {
    label: "CDMO PE-PS代理",
    methods: ["PE", "EV/EBITDA（待补）", "DCF（待补）", "PS（辅助）"],
    weights: { peTtm: 0.75, psTtm: 0.25 },
    requiredMetric: "peTtm",
    positiveCap: 5,
    confidencePenalty: 1,
    caveat: "缺少在手订单、产能利用率、客户集中度和EV/EBITDA"
  },
  hospitalServices: {
    label: "医院/体检 PE-PB代理",
    methods: ["PE", "EV/EBITDA（待补）", "DCF（待补）", "PB（辅助）"],
    weights: { peTtm: 0.7, pbMrq: 0.3 },
    requiredMetric: "peTtm",
    positiveCap: 5,
    confidencePenalty: 1,
    caveat: "缺少同店增长、床位利用率、单院成熟度、租赁负债和EV/EBITDA"
  },
  biotechPlatform: {
    label: "生物技术平台 SOTP",
    methods: ["服务业务估值", "管线rNPV", "授权SOTP", "净现金"],
    weights: {},
    unavailable: true,
    caveat: "服务收入、技术平台和自研管线经济性不同，需要SOTP/rNPV，暂不修正分数"
  },
  broadHealthcareServices: {
    label: "医疗服务（宽口径）",
    methods: ["PE", "PS（辅助）", "主营细分待确认"],
    weights: { peTtm: 0.7, psTtm: 0.3 },
    positiveCap: 3,
    confidencePenalty: 2,
    caveat: "行业标签可能混入医院、CRO、CDMO和技术平台，正向加分受限"
  },
  broadBiotech: {
    label: "生物制品（宽口径）",
    methods: ["PE", "PS", "管线SOTP（待补）"],
    weights: { peTtm: 0.6, psTtm: 0.4 },
    positiveCap: 4,
    confidencePenalty: 1,
    caveat: "行业标签未区分疫苗、血制品、培养基和创新生物药，正向加分受限"
  },
  environmentalProjects: {
    label: "环保工程 PE-PB-PS",
    methods: ["PE", "PB", "PS（辅助）"],
    weights: { peTtm: 0.4, pbMrq: 0.4, psTtm: 0.2 },
    positiveCap: 4,
    confidencePenalty: 1,
    caveat: "缺少应收账款、项目现金流和特许经营权负债校验"
  },
  industrialMaterials: {
    label: "工业材料 PE-PB-PS",
    methods: ["PE", "PB", "PS"],
    weights: { peTtm: 0.45, pbMrq: 0.35, psTtm: 0.2 },
    positiveCap: 5,
    caveat: "产品结构和原材料传导差异较大，当前为宽口径代理估值"
  },
  salesGrowth: {
    label: "高成长 PS-PE",
    methods: ["PS", "PE（盈利后）"],
    weights: { psTtm: 0.7, peTtm: 0.3 }
  },
  earningsGrowth: {
    label: "成长 PE-PS",
    methods: ["PE", "PS"],
    weights: { peTtm: 0.65, psTtm: 0.35 }
  },
  consumer: {
    label: "消费品牌 PE-PS",
    methods: ["PE", "PS"],
    weights: { peTtm: 0.7, psTtm: 0.3 }
  },
  special: {
    label: "特殊资产深度估值",
    methods: ["NAV/rNPV/SOTP"],
    weights: {},
    unavailable: true,
    caveat: "当前批量字段不足，需要NAV、rNPV或SOTP，暂不修正分数"
  },
  general: {
    label: "通用盈利 PE-PB-PS",
    methods: ["PE", "PB", "PS"],
    weights: { peTtm: 0.6, pbMrq: 0.2, psTtm: 0.2 }
  }
};

const TEMPLATE_RULES = [
  ["bank", /银行/],
  ["insurance", /保险/],
  ["broker", /证券|券商|多元金融/],
  ["special", /房地产开发|创新药/],
  ["cyclical", /煤炭|油气|石油|工业金属|贵金属|小金属|能源金属|钢铁|化学原料|化学制品|农化制品|造纸|水泥|玻璃玻纤|航运|港口|种植|养殖/],
  ["assetHeavy", /电力|燃气|水务|公路铁路|航空机场|通信服务|汽车整车|商用车|光伏发电|风力发电|炼化|油服工程/],
  ["maturePharma", /化学制药/],
  ["broadHealthcareServices", /医疗服务/],
  ["broadBiotech", /生物制品/],
  ["environmentalProjects", /环境治理|环保设备|专业工程|基础建设/],
  ["industrialMaterials", /金属新材料|塑料|装修建材|包装印刷/],
  ["semiconductorEquipment", /半导体设备/],
  ["semiconductorPackaging", /集成电路封测/],
  ["semiconductorDesign", /数字芯片设计|集成电路设计/],
  ["broadSemiconductor", /半导体/],
  ["broadElectronics", /其他电子|电子元件|元件|光学光电子/],
  ["industrialEquipment", /自动化设备|通用设备|专用设备|电网设备|风电设备|光伏设备|轨交设备|其他电源设备/],
  ["defense", /军工电子|航空装备|航天装备|航海装备/],
  ["salesGrowth", /软件开发|IT服务|互联网|云计算/],
  ["earningsGrowth", /消费电子|计算机设备|汽车零部件|医疗器械|通信设备/],
  ["consumer", /食品饮料|休闲食品|白酒|饮料乳品|家电|服装家纺|化妆品|珠宝首饰|饰品|零售|旅游|酒店|餐饮|家居用品|影视院线/]
];

function finitePositiveMetric(value, metricKey) {
  const metric = METRICS[metricKey];
  const number = Number(value);
  if (!metric || !Number.isFinite(number) || number <= 0 || number > metric.max) return null;
  return number;
}

const CONTEXT_TEMPLATE_RULES = [
  ["biotechPlatform", /模式动物|全人抗体|抗体发现|管线授权|药物靶点/],
  ["cdmoServices", /CDMO|合同生产|原料药.{0,8}(研发|生产)|医药中间体.{0,8}(研发|生产)/i],
  ["croServices", /临床前|非临床评价|药物评价|合同研究|临床研究|\bCRO\b/i],
  ["hospitalServices", /医院|医疗机构|诊疗服务|体检服务|专科医疗/],
  ["distributor", /电子元器件.{0,12}(分销|代理)|代理.{0,12}分销|分销业务/],
  ["semiconductorPackaging", /集成电路.{0,8}(封装|测试)|封装测试|封测服务/],
  ["semiconductorEquipment", /半导体.{0,12}(设备|探针卡)|直写光刻|薄膜沉积|晶圆测试核心硬件/],
  ["semiconductorMaterials", /半导体.{0,12}(材料|硅片|靶材)|电子化学品|环氧塑封料|光刻胶/],
  ["memoryCycle", /存储芯片|半导体存储|NOR\s*Flash|NAND\s*Flash|EEPROM|存储模组|企业级存储/],
  ["semiconductorDesign", /芯片.{0,8}(设计|研发)|集成电路.{0,8}(设计|研发)|SoC|GPU|ASIC|射频前端芯片/]
];

function contextTemplateKey(context = "") {
  const text = String(context || "").trim();
  return CONTEXT_TEMPLATE_RULES.find(([, pattern]) => pattern.test(text))?.[0] || "";
}

function valuationTemplateKey(industry = "", context = "", symbol = "") {
  const audited = auditedTemplateOverride(symbol);
  if (audited) return audited;
  const contextual = contextTemplateKey(context);
  if (contextual) return contextual;
  const text = String(industry || "").trim();
  return TEMPLATE_RULES.find(([, pattern]) => pattern.test(text))?.[0] || "general";
}

function valuationTemplate(industry = "", context = "", symbol = "") {
  const audited = auditedTemplateOverride(symbol);
  const contextual = audited ? "" : contextTemplateKey(context);
  const key = audited || contextual || valuationTemplateKey(industry);
  return {
    key,
    classificationSource: audited ? "audited-business" : contextual ? "row-context" : "industry",
    ...TEMPLATES[key]
  };
}

function percentile(values, target) {
  if (!values.length || !Number.isFinite(target)) return null;
  let below = 0;
  let equal = 0;
  for (const value of values) {
    if (value < target) below += 1;
    else if (value === target) equal += 1;
  }
  return (below + equal * 0.5) / values.length;
}

function buildValuationBenchmarks(quotes = []) {
  const industry = new Map();
  const template = new Map();
  for (const quote of quotes) {
    const industryKey = String(quote.industry || "未分类");
    const templateKey = valuationTemplateKey(industryKey, "", quote.symbol);
    if (!industry.has(industryKey)) industry.set(industryKey, []);
    if (!template.has(templateKey)) template.set(templateKey, []);
    industry.get(industryKey).push(quote);
    template.get(templateKey).push(quote);
  }
  return { industry, template };
}

function peerValues(benchmarks, quote, templateKey, metricKey) {
  const valueKey = METRICS[metricKey].quoteKey;
  const collect = (rows) => rows
    .map((item) => finitePositiveMetric(item[valueKey], metricKey))
    .filter((value) => value != null);
  const industryRows = benchmarks.industry.get(String(quote.industry || "未分类")) || [];
  const industryValues = collect(industryRows);
  if (industryValues.length >= MIN_PEER_COUNT) {
    return { values: industryValues, scope: "industry" };
  }
  const templateValues = collect(benchmarks.template.get(templateKey) || []);
  if (templateValues.length >= MIN_PEER_COUNT) {
    return { values: templateValues, scope: "template" };
  }
  return { values: [], scope: "missing" };
}

function roeQualityAdjustment(row) {
  const roe = Number(row?.metrics?.roe);
  if (!Number.isFinite(roe)) return 0;
  if (roe >= 0.15) return 2;
  if (roe < 0.05) return -2;
  return 0;
}

function confidenceLabel(metricCount, usedTemplateFallback, penalty = 0) {
  let level = metricCount >= 2 && !usedTemplateFallback ? 2 : metricCount >= 1 ? 1 : 0;
  level = Math.max(0, level - penalty);
  return ["低", "中", "高"][level];
}

function valuationTone(adjustment) {
  if (adjustment >= 5) return "cheap";
  if (adjustment <= -5) return "expensive";
  return "neutral";
}

function calculateAshareValuation(row, quote = {}, benchmarks) {
  const context = [
    row?.name,
    row?.forecast?.reason,
    row?.forecast?.content,
    row?.businessDescription,
    row?.productSummary
  ].filter(Boolean).join(" ");
  const template = valuationTemplate(quote.industry, context, quote.symbol || row?.symbol);
  const baseScore = Number.isFinite(Number(row?.baseScore)) ? Number(row.baseScore) : Number(row?.score || 0);
  if (template.unavailable) {
    return {
      status: "unavailable",
      templateKey: template.key,
      templateLabel: template.label,
      classificationSource: template.classificationSource,
      methods: template.methods,
      industry: quote.industry || "未分类",
      tradeDate: quote.tradeDate || "",
      baseScore,
      adjustment: 0,
      rawScore: baseScore,
      totalScore: baseScore,
      confidence: "低",
      tone: "neutral",
      metrics: {},
      caveat: template.caveat,
      reason: "需要深度估值，榜单暂不加减分"
    };
  }

  const metrics = {};
  let weightedCheapness = 0;
  let availableWeight = 0;
  let usedTemplateFallback = false;
  for (const [metricKey, weight] of Object.entries(template.weights)) {
    const value = finitePositiveMetric(quote[METRICS[metricKey].quoteKey], metricKey);
    if (value == null) continue;
    const peers = peerValues(benchmarks, quote, template.key, metricKey);
    if (!peers.values.length) continue;
    const rank = percentile(peers.values, value);
    if (rank == null) continue;
    if (peers.scope === "template") usedTemplateFallback = true;
    metrics[metricKey] = {
      key: metricKey,
      label: METRICS[metricKey].label,
      value,
      percentile: rank,
      peerCount: peers.values.length,
      peerScope: peers.scope
    };
    weightedCheapness += (1 - rank) * weight;
    availableWeight += weight;
  }

  const missingRequiredMetric = template.requiredMetric && !metrics[template.requiredMetric];
  if (!availableWeight || missingRequiredMetric) {
    return {
      status: "missing",
      templateKey: template.key,
      templateLabel: template.label,
      classificationSource: template.classificationSource,
      methods: template.methods,
      industry: quote.industry || "未分类",
      tradeDate: quote.tradeDate || "",
      baseScore,
      adjustment: 0,
      rawScore: baseScore,
      totalScore: baseScore,
      confidence: "低",
      tone: "neutral",
      metrics: {},
      caveat: template.caveat || "有效估值倍数或同行样本不足",
      reason: missingRequiredMetric
        ? `${METRICS[template.requiredMetric].label}主指标缺失，辅助倍数不单独计分`
        : "估值数据不足，榜单暂不加减分"
    };
  }

  const cheapness = weightedCheapness / availableWeight;
  const qualityAdjustment = template.quality === "roe" ? roeQualityAdjustment(row) : 0;
  let adjustment = Math.round((cheapness - 0.5) * 30 + qualityAdjustment);
  adjustment = Math.max(-15, Math.min(template.positiveCap ?? 15, adjustment));
  const rawScore = Math.round(baseScore + adjustment);
  const totalScore = Math.max(0, Math.min(100, rawScore));
  const primary = Object.values(metrics).sort(
    (a, b) => (template.weights[b.key] || 0) - (template.weights[a.key] || 0)
  )[0];
  const percentileText = primary ? `${primary.label}处于同行${Math.round(primary.percentile * 100)}%分位` : "";
  return {
    status: "ok",
    templateKey: template.key,
    templateLabel: template.label,
    classificationSource: template.classificationSource,
    methods: template.methods,
    industry: quote.industry || "未分类",
    tradeDate: quote.tradeDate || "",
    baseScore,
    adjustment,
    rawScore,
    totalScore,
    confidence: confidenceLabel(Object.keys(metrics).length, usedTemplateFallback, template.confidencePenalty || 0),
    tone: valuationTone(adjustment),
    metrics,
    caveat: template.caveat || "",
    reason: percentileText || "已按同行当前估值分位计算"
  };
}

function applyAshareValuations(rows = [], quotes = []) {
  const benchmarks = buildValuationBenchmarks(quotes);
  const quoteMap = new Map(quotes.map((quote) => [String(quote.symbol || ""), quote]));
  for (const row of rows) {
    row.baseScore = Number(row.score || 0);
    row.valuation = calculateAshareValuation(row, quoteMap.get(String(row.symbol || "")) || {}, benchmarks);
    row.score = row.valuation.totalScore;
  }
  return rows;
}

function refreshAshareCompositeScore(row) {
  if (!row?.valuation) return row;
  row.valuation.baseScore = Number(row.baseScore || 0);
  row.valuation.rawScore = Math.round(row.valuation.baseScore + Number(row.valuation.adjustment || 0));
  row.valuation.totalScore = Math.max(
    0,
    Math.min(100, row.valuation.rawScore)
  );
  row.score = row.valuation.totalScore;
  return row;
}

module.exports = {
  MIN_PEER_COUNT,
  METRICS,
  TEMPLATES,
  valuationTemplateKey,
  valuationTemplate,
  percentile,
  buildValuationBenchmarks,
  calculateAshareValuation,
  applyAshareValuations,
  refreshAshareCompositeScore
};
