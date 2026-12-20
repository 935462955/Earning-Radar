const { normalizeSignalText, escapeRegExp } = require("../../core/text");

const SIGNAL_PATTERNS = [
  {
    label: "行业龙头/全球领先",
    score: 8,
    patterns: [
      /(?:公司|本公司|集团|本集团|发行人)(?:是|为|系|属于|已成为|已经成为|稳居|位居|处于|保持|继续保持)[^。；;]{0,36}(?:全球|世界|国际|国内|全国|行业|产业)(?:领先|龙头|领军|头部|第一(?:梯队)?|最大(?:的)?)[^。；;]{0,28}(?:企业|公司|厂商|供应商|制造商|服务商|平台|地位|之一)?/gi,
      /(?:公司|本公司|集团|本集团|发行人)[^。；;]{0,30}(?:市场份额|市场占有率|市占率|销售额|销售量|出货量|装机量|产销量)[^。；;]{0,45}(?:排名|位列|位居|稳居|保持)[^。；;]{0,18}(?:全球|世界|国际|国内|全国|行业|产业)?[^。；;]{0,8}(?:第?一|首位|榜首)/gi,
      /(?:全球|世界|国际|国内|全国|行业|产业)[^。；;]{0,24}(?:市场份额|市场占有率|市占率|销售额|销售量|出货量|装机量|产销量)[^。；;]{0,28}(?:排名|位列|位居|稳居|保持)[^。；;]{0,18}(?:第?一|首位|榜首)/gi,
      /(?:we|the\s+company|our\s+company|the\s+group)\s+(?:are|is|remain|remains|have\s+become|has\s+become|continue\s+to\s+be)\s+(?:an?\s+|one\s+of\s+the\s+)?(?:global|world(?:'s)?|international|national|industry|market)?\s*(?:leading|leader|leaders|largest|market\s+leader|industry\s+leader)[^.。；;]{0,80}/gi,
      /(?:we|the\s+company|our\s+company|the\s+group)[^.。；;]{0,80}(?:market\s+share|sales|shipments?|installed\s+base|production)[^.。；;]{0,80}(?:rank(?:ed|s)?|remain(?:ed|s)?|hold(?:s|ing)?)\s+(?:number\s+one|no\.?\s*1|first|the\s+top\s+position)/gi,
      /(?:rank(?:ed|s)?|remain(?:ed|s)?|hold(?:s|ing)?)\s+(?:number\s+one|no\.?\s*1|first|the\s+top\s+position)[^.。；;]{0,70}(?:globally|worldwide|in\s+the\s+(?:global|worldwide|domestic|industry)\s+market)/gi
    ]
  },
  {
    label: "产品供不应求",
    score: 18,
    patterns: [
      /demand\s+(?:continues\s+to\s+)?(?:exceeds|exceeded|outpaces|outpaced|exceeding|outpacing)\s+(?:our\s+)?supply/gi,
      /demand(?:\s+\w+){0,10}\s+(?:exceeds|exceeded|outpaces|outpaced|exceeding|outpacing)(?:\s+\w+){0,12}\s+supply(?:\s+growth)?/gi,
      /demand[^.。；;]{0,140}(?:exceeds|exceeded|outpaces|outpaced|exceeding|outpacing|outstrips|outstripped)[^.。；;]{0,80}supply(?:\s+growth)?/gi,
      /growth[^.。；;]{0,120}(?:exceeds|exceeded|exceeding|outpaces|outpaced|outpacing)[^.。；;]{0,60}(?:our\s+)?supply\s+growth/gi,
      /market\s+demand(?:\s+\w+){0,4}\s+exceed(?:s|ed|ing)?(?:\s+\w+){0,4}\s+industry\s+supply/gi,
      /supply\s+constrained|capacity\s+constrained/gi,
      /sold\s+out|oversubscribed/gi,
      /供不应求|需求(?:持续)?超过(?:行业)?供给|供给(?:无法|不能)满足需求/gi,
      /(?:产能|供应|供给)(?:不足|受限|瓶颈)|供需(?:趋紧|偏紧|紧张)/gi
    ]
  },
  {
    label: "行业高景气度上行",
    score: 14,
    patterns: [
      /industry\s+(?:upcycle|tailwinds?|momentum)/gi,
      /favorable\s+(?:industry|market)\s+conditions/gi,
      /robust\s+(?:industry|market)\s+demand/gi,
      /secular\s+growth\s+(?:trend|opportunit(?:y|ies))/gi,
      /行业(?:进入|处于|维持|保持)?(?:新一轮)?景气(?:周期)?(?:上行|上升|向上|高景气)/gi,
      /行业上行(?:周期|机遇)|存储行业景气度上行|市场呈现(?:出)?(?:高景气|景气度上行)/gi,
      /(?:半导体|存储|DRAM|NAND|晶圆)[^。；;]{0,50}(?:产业|行业|市场)?[^。；;]{0,20}景气/gi,
      /受益于[^。；;]{0,80}行业[^。；;]{0,40}(?:高景气|上行|景气周期)/gi
    ]
  },
  {
    label: "市场超预期拓展",
    score: 14,
    patterns: [
      /(?:market|customer)\s+(?:adoption|expansion)\s+(?:has\s+)?(?:exceeded|outpaced)\s+(?:our\s+)?expectations/gi,
      /better\s+than\s+expected\s+(?:demand|adoption|growth)/gi,
      /expanded\s+(?:into|across)\s+new\s+markets/gi,
      /accelerated\s+(?:customer\s+)?adoption/gi,
      /市场(?:与业务)?(?:成长突破|拓展|开拓)|大力拓展(?:全球)?(?:头部)?客户/gi,
      /(?:客户|市场)(?:导入|拓展)[^。；;]{0,80}(?:突破|增长|提升)/gi,
      /进入(?:了)?全球[^。；;]{0,50}供应链体系|市场份额(?:同比)?(?:有所)?(?:提升|增长)/gi
    ]
  },
  {
    label: "新品上市持续超预期",
    score: 14,
    patterns: [
      /new\s+product\s+(?:launch|ramp|introduction)[^.]{0,120}(?:exceeded|ahead\s+of|better\s+than)\s+(?:our\s+)?expectations/gi,
      /(?:launch|ramp)\s+(?:continues\s+to\s+)?(?:exceed|outperform)\s+(?:our\s+)?expectations/gi,
      /strong\s+(?:initial\s+)?demand\s+for\s+(?:our\s+)?new\s+products?/gi,
      /(?:新品|新产品|新兴[^。；;]{0,12}产品)[^。；;]{0,80}(?:放量|导入|量产|爬坡|增长|突破)/gi,
      /AI[^。；;]{0,20}(?:新品|新产品|新兴[^。；;]{0,12}产品)[^。；;]{0,80}(?:收入|放量|增长)/gi
    ]
  },
  {
    label: "产品价格中枢持续上涨",
    score: 14,
    patterns: [
      /higher\s+(?:average\s+)?selling\s+prices?/gi,
      /average\s+selling\s+price(?:s|\s+\(asp\))?\s+(?:increased|rose|expanded)/gi,
      /\bASP\b\s+(?:increased|rose|expanded)/gi,
      /\b(?:implemented|realized|benefited\s+from)\s+price\s+increases?\b/gi,
      /\bpricing\s+(?:improved|increased|expanded|strength|power)\b|\bfavorable\s+pricing\b/gi,
      /产品价格(?:持续)?(?:上涨|普涨|提升)|价格(?:持续)?(?:大幅)?上涨/gi,
      /销售价格[^。；;]{0,30}(?:增加|上涨|提升)|产品单价[^。；;]{0,30}(?:提升|上涨)|均价[^。；;]{0,30}(?:提升|上涨)/gi,
      /全面调价|全面价格调整|价格调整[^。；;]{0,50}(?:收入|毛利率|盈利)/gi
    ]
  },
  {
    label: "供给偏紧",
    score: 14,
    patterns: [
      /supply\s+(?:remains|remained|is)\s+tight/gi,
      /tight\s+supply|limited\s+supply/gi,
      /inventory\s+(?:remains|remained|is)\s+(?:lean|low)/gi,
      /constraints?\s+on\s+(?:supply|capacity|production)/gi,
      /供需(?:趋紧|偏紧|紧张)|供应(?:偏紧|紧张|受限)|供给(?:偏紧|紧张|受限)/gi,
      /(?:产能|供给|供应|晶圆产能)[^。；;]{0,40}(?:增长有限|供给有限|供应有限|释放有限)/gi,
      /锁定[^。；;]{0,40}供应链|核心供应链资源|产能(?:紧张|受限|瓶颈)/gi,
      /为保障销售订单交付进行备货|预收客户[^。；;]{0,30}货款/gi
    ]
  },
  {
    label: "需求旺盛",
    score: 14,
    patterns: [
      /strong\s+(?:customer\s+)?demand/gi,
      /strong\s+(?:industry\s+)?demand\s+growth/gi,
      /rapidly\s+growing\s+(?:customer\s+)?demand/gi,
      /customers?[^.。；;]{0,100}rapidly\s+growing\s+demand/gi,
      /accelerated\s+demand\s+for/gi,
      /demand\s+growth\s+(?:accelerated|accelerates|accelerating)/gi,
      /continued\s+strong\s+demand\s+for/gi,
      /robust\s+(?:customer\s+)?demand/gi,
      /demand\s+(?:remains|remained|is)\s+(?:strong|robust|healthy)/gi,
      /record\s+(?:orders|bookings|backlog)/gi,
      /市场需求(?:旺盛|强劲|稳步增长|持续攀升)|需求(?:爆发|旺盛|强劲|持续攀升)/gi,
      /算力需求[^。；;]{0,40}(?:持续攀升|强劲)|AI[^。；;]{0,30}需求[^。；;]{0,40}(?:爆发|驱动|增长)/gi,
      /(?:端侧AI|AI)[^。；;]{0,50}(?:存储|算力|服务器)[^。；;]{0,50}需求[^。；;]{0,40}(?:爆发|强劲|快速增长|大幅增长|持续攀升)/gi,
      /终端客户[^。；;]{0,40}强劲投入|订单(?:饱满|充足|持续增长)|出货(?:持续)?增长/gi
    ]
  },
  {
    label: "需求改善",
    score: 6,
    patterns: [
      /increasing\s+demand\s+for/gi,
      /demand\s+(?:increased|improved|recovered|is\s+recovering)/gi,
      /recovery\s+in\s+(?:customer\s+|market\s+)?demand/gi,
      /(?:下游|终端|客户|市场|行业)[^。；;]{0,40}需求(?:增加|增长|提升|回暖|复苏)/gi,
      /需求(?:增加|增长|提升|回暖|复苏)[^。；;]{0,60}(?:良好|外部环境|拉动|驱动|改善)/gi
    ]
  }
];

function isLikelyNegativeSignal(label, phrase, context) {
  const text = `${phrase} ${context}`.toLowerCase();
  if (label === "行业龙头/全球领先") {
    return (
      /(?:力争|争取|致力于|目标是|目标为|有望|力求|努力|打造|计划|拟|希望)(?:[^。；;]{0,36})(?:领先|龙头|领军|第一)/i.test(text) ||
      /(?:尚未|未能|不再|失去|落后于|弱于|低于)(?:[^。；;]{0,36})(?:领先|龙头|领军|第一)/i.test(text) ||
      /\b(?:aim|aims|aspire|aspires|seek|seeks|strive|strives|plan|plans|hope|hopes|expect|expects|may|might|could)\b[^.。；;]{0,80}\b(?:leader|leading|number one|no\.?\s*1|first)\b/i.test(text) ||
      /\b(?:no longer|not|never|failed to|behind)\b[^.。；;]{0,60}\b(?:leader|leading|number one|no\.?\s*1|first)\b/i.test(text)
    );
  }
  if (
    ["产品供不应求", "供给偏紧", "需求旺盛", "需求改善"].includes(label) &&
    (/(?:cannot|can not)\s+assure|no assurance/i.test(text) ||
      /\bif\b[^.。；;]{0,180}\b(?:demand|supply|capacity)\b/i.test(text) ||
      /\b(?:may|might|could|would)\b[^.。；;]{0,120}\b(?:unable|fail|insufficient|shortage|constraint|demand|supply)\b/i.test(text) ||
      /\b(?:risk that|subject to (?:the )?risk|could harm)\b/i.test(text))
  ) {
    return true;
  }
  if (label === "产品价格中枢持续上涨") {
    return (
      /\bunfavorable pricing\b/i.test(text) ||
      /not be able to fully offset[^.。；;]{0,120}price increases?/i.test(text) ||
      /energy price increases? or shortages?/i.test(text) ||
      /tariffs?[^.。；;]{0,120}price increases?/i.test(text) ||
      /costs?[^.。；;]{0,80}inflationary[^.。；;]{0,120}price increases?/i.test(text)
    );
  }
  if (label === "行业高景气度上行") {
    return /unfavorable market conditions|adverse market conditions|market risk/i.test(text);
  }
  return false;
}

function contextAround(text, index, length) {
  const start = Math.max(0, index - 130);
  const end = Math.min(text.length, index + length + 190);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

function customSignalPatterns(customKeywordRules = []) {
  return customKeywordRules.map((rule) => ({
    label: `自定义：${rule.label}`,
    score: 8,
    patterns: rule.terms.map((term) => new RegExp(escapeRegExp(term), "gi"))
  }));
}

function findSignals(text, doc, customKeywordRules = []) {
  const normalizedText = normalizeSignalText(text);
  const hits = [];
  for (const signal of [...SIGNAL_PATTERNS, ...customSignalPatterns(customKeywordRules)]) {
    const signalHits = [];
    for (const pattern of signal.patterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(normalizedText)) && signalHits.length < 2) {
        const context = contextAround(normalizedText, match.index, match[0].length);
        if (isLikelyNegativeSignal(signal.label, match[0], context)) continue;
        signalHits.push({
          label: signal.label,
          phrase: match[0],
          context,
          form: doc.form,
          filingDate: doc.filingDate,
          url: doc.url
        });
      }
      if (signalHits.length >= 2) break;
    }
    if (signalHits.length) {
      hits.push({ label: signal.label, score: signal.score, hits: signalHits });
    }
  }
  return hits;
}

function uniqueSignals(signals) {
  const seen = new Set();
  const output = [];
  for (const signal of signals) {
    const key = `${signal.label}-${signal.hits[0]?.phrase}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(signal);
  }
  return output;
}

module.exports = {
  SIGNAL_PATTERNS,
  contextAround,
  customSignalPatterns,
  findSignals,
  uniqueSignals
};
