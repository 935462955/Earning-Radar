const { contextAround } = require("../ranking/signals");

const ANALYSIS_EVIDENCE_PATTERNS = [
  { label: "需求/订单", pattern: /(?:demand|orders?|bookings?|backlog|客户需求|订单|在手订单|需求旺盛|供不应求)/gi },
  { label: "定价权/价格", pattern: /(?:pricing|price increases?|average selling price|ASP|gross margin|价格|涨价|单价|毛利率|定价)/gi },
  { label: "竞争/壁垒", pattern: /(?:competition|competitive|competitors?|market share|moat|barrier|substitute|竞争|市占率|替代|壁垒|垄断|寡头)/gi },
  { label: "产能/供给", pattern: /(?:capacity|supply|production|inventory|utilization|产能|供给|库存|稼动率|扩产)/gi },
  { label: "客户/集中度", pattern: /(?:customer concentration|major customers?|top customers?|客户集中|前五大客户|主要客户|大客户)/gi },
  { label: "持续性/展望", pattern: /(?:guidance|outlook|expect|forecast|sustainable|visibility|展望|预计|指引|持续|可持续|确定性)/gi },
  { label: "现金流/回款", pattern: /(?:cash flow|receivables?|collection|working capital|现金流|应收|回款|营运资金)/gi }
];

const ANALYSIS_RISK_PATTERNS = [
  { label: "现金流背离", pattern: /(?:经营活动产生的现金流量净额|经营现金流|现金流量|cash flow|operating cash).*?(?:为负|下降|减少|恶化|低于|背离|净流出|negative|decline|decrease|used in)/gi },
  { label: "应收/回款风险", pattern: /(?:应收账款|应收款项|坏账|信用减值|回款|账龄|receivables?|allowance for credit losses|credit loss|collection)/gi },
  { label: "存货/跌价风险", pattern: /(?:存货|库存|跌价准备|滞销|减值|inventory|write-down|obsolete|slow-moving)/gi },
  { label: "客户集中风险", pattern: /(?:客户集中|前五大客户|第一大客户|主要客户|major customer|customer concentration|top customer)/gi },
  { label: "毛利率/价格压力", pattern: /(?:毛利率|销售价格|产品价格|价格下降|价格波动|gross margin|pricing pressure|average selling price|ASP)/gi },
  { label: "负债/流动性风险", pattern: /(?:资产负债率|短期借款|有息负债|流动性|偿债|债务|liquidity|debt|borrowings|going concern)/gi },
  { label: "收入确认风险", pattern: /(?:收入确认|履约义务|合同资产|合同负债|退货|返利|revenue recognition|performance obligation|contract asset|contract liability)/gi },
  { label: "诉讼/担保/或有事项", pattern: /(?:诉讼|仲裁|担保|或有负债|预计负债|违规|处罚|litigation|arbitration|guarantee|contingenc|penalt)/gi },
  { label: "关联交易/资金占用", pattern: /(?:关联交易|关联方|资金占用|非经营性资金|related part|connected transaction)/gi },
  { label: "审计/内控风险", pattern: /(?:非标|保留意见|强调事项|内部控制|重大缺陷|material weakness|internal control|qualified opinion|emphasis of matter)/gi }
];

function matchedEvidenceExcerpts(text, doc = {}, patterns = ANALYSIS_EVIDENCE_PATTERNS, limit = 10) {
  const output = [];
  const seen = new Set();
  for (const item of patterns) {
    item.pattern.lastIndex = 0;
    let match;
    while ((match = item.pattern.exec(text)) && output.length < limit) {
      const context = contextAround(text, match.index, match[0].length);
      const key = `${item.label}:${context}`;
      if (seen.has(key)) continue;
      seen.add(key);
      output.push({
        label: item.label,
        phrase: match[0],
        context,
        form: doc.form || "",
        filingDate: doc.filingDate || "",
        url: doc.url || ""
      });
      break;
    }
    if (output.length >= limit) break;
  }
  return output;
}

function evidenceExcerpts(text, doc = {}, limit = 10) {
  return matchedEvidenceExcerpts(text, doc, ANALYSIS_EVIDENCE_PATTERNS, limit);
}

function riskEvidenceExcerpts(text, doc = {}, limit = 12) {
  return matchedEvidenceExcerpts(text, doc, ANALYSIS_RISK_PATTERNS, limit);
}

module.exports = {
  ANALYSIS_EVIDENCE_PATTERNS,
  ANALYSIS_RISK_PATTERNS,
  matchedEvidenceExcerpts,
  evidenceExcerpts,
  riskEvidenceExcerpts
};
