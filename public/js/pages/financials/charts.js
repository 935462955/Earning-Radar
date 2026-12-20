import { $ } from "../../core/dom.js";
import { state } from "../../core/state.js";
import {
  baseFinancialChartOption,
  chartContainer,
  countAxisFormatter,
  financialValue,
  financialSeries,
  financialForecastSeries,
  marketCapChartPoints,
  moneyAxisFormatter,
  pointLabel,
  percentAxisFormatter,
  shareholderDisplayPoints
} from "./helpers.js";

const STATEMENT_PERIOD_LIMIT = 16;
const STATEMENT_DEFINITIONS = [
  {
    id: "income",
    title: "利润表",
    caption: "利润形成瀑布 · 单季绝对金额",
    metrics: [
      ["operatingCost", "营业成本", "negative"],
      ["researchExpense", "研发费用", "negative"],
      ["salesExpense", "销售费用", "negative"],
      ["managementExpense", "管理费用", "negative"],
      ["interestExpense", "利息费用", "negative"],
      ["taxesAndSurcharges", "税金及附加", "negative"],
      ["assetImpairmentIncome", "资产减值损失", "negative"],
      ["creditImpairmentIncome", "信用减值损失", "negative"],
      ["incomeTaxExpense", "所得税费用", "negative"],
      ["interestIncome", "利息收入", "positive"],
      ["investmentIncome", "投资收益", "positive"],
      ["fairValueChangeIncome", "公允价值变动", "positive"],
      ["otherIncome", "其他收益", "positive"],
      ["otherIncomeExpenseNet", "其他收入（费用）净额", "positive"],
      ["nonOperatingIncome", "营业外收入", "positive"],
      ["nonOperatingExpense", "营业外支出", "negative"]
    ]
  },
  {
    id: "balance",
    title: "资产负债表",
    caption: "期末明细 · 绝对金额",
    metrics: [
      ["cash", "货币资金", "positive"],
      ["tradingFinancialAssets", "交易性金融资产", "positive"],
      ["derivativeFinancialAssets", "衍生金融资产", "positive"],
      ["notesReceivable", "应收票据", "positive"],
      ["accountsReceivable", "应收账款", "positive"],
      ["financeReceivable", "应收款项融资", "positive"],
      ["prepayments", "预付款项", "positive"],
      ["otherReceivables", "其他应收款", "positive"],
      ["inventory", "存货", "positive"],
      ["contractAssets", "合同资产", "positive"],
      ["heldForSaleAssets", "持有待售资产", "positive"],
      ["currentPortionNoncurrentAssets", "一年内到期非流动资产", "positive"],
      ["otherCurrentAssets", "其他流动资产", "positive"],
      ["fixedAssets", "固定资产", "positive"],
      ["constructionInProgress", "在建工程", "positive"],
      ["rightOfUseAssets", "使用权资产", "positive"],
      ["intangibleAssets", "无形资产", "positive"],
      ["goodwill", "商誉", "positive"],
      ["developmentCosts", "开发支出", "positive"],
      ["longTermPrepaidExpenses", "长期待摊费用", "positive"],
      ["investmentProperties", "投资性房地产", "positive"],
      ["longTermReceivables", "长期应收款", "positive"],
      ["debtInvestments", "债权投资", "positive"],
      ["otherDebtInvestments", "其他债权投资", "positive"],
      ["otherEquityInvestments", "其他权益工具投资", "positive"],
      ["otherNoncurrentFinancialAssets", "其他非流动金融资产", "positive"],
      ["longTermEquityInvestment", "长期股权投资", "positive"],
      ["deferredTaxAssets", "递延所得税资产", "positive"],
      ["otherNoncurrentAssets", "其他非流动资产", "positive"],
      ["shortTermLoans", "短期借款", "negative"],
      ["tradingFinancialLiabilities", "交易性金融负债", "negative"],
      ["derivativeFinancialLiabilities", "衍生金融负债", "negative"],
      ["notesPayable", "应付票据", "negative"],
      ["accountsPayable", "应付账款", "negative"],
      ["contractLiabilities", "合同负债", "negative"],
      ["employeeCompensationPayable", "应付职工薪酬", "negative"],
      ["taxesPayable", "应交税费", "negative"],
      ["otherPayables", "其他应付款", "negative"],
      ["heldForSaleLiabilities", "持有待售负债", "negative"],
      ["otherCurrentLiabilities", "其他流动负债", "negative"],
      ["currentPortionNoncurrentLiabilities", "一年内到期非流动负债", "negative"],
      ["currentProvisions", "流动预计负债", "negative"],
      ["noncurrentProvisions", "预计负债", "negative"],
      ["leaseLiabilities", "租赁负债", "negative"],
      ["longTermPayables", "长期应付款", "negative"],
      ["specialPayables", "专项应付款", "negative"],
      ["deferredTaxLiabilities", "递延所得税负债", "negative"],
      ["deferredIncome", "递延收益", "negative"]
    ]
  },
  {
    id: "cashflow",
    title: "现金流量表",
    caption: "三类活动瀑布 · 现金质量与趋势",
    metrics: [
      ["cashReceivedFromSales", "销售收现", "positive"],
      ["taxRefundsReceived", "收到税费返还", "positive"],
      ["otherOperatingCashReceived", "其他经营流入", "positive"],
      ["cashPaidForGoods", "购买商品付现", "negative"],
      ["cashPaidToEmployees", "支付职工现金", "negative"],
      ["taxesPaid", "支付税费", "negative"],
      ["otherOperatingCashPaid", "其他经营流出", "negative"],
      ["investmentWithdrawals", "收回投资", "positive"],
      ["investmentIncomeCash", "取得投资收益", "positive"],
      ["assetDisposalCashReceived", "处置长期资产收现", "positive"],
      ["subsidiaryDisposalCashReceived", "处置子公司收现", "positive"],
      ["otherInvestingCashReceived", "其他投资流入", "positive"],
      ["capex", "购建长期资产", "negative"],
      ["investmentsPaid", "投资支付现金", "negative"],
      ["subsidiaryAcquisitionCashPaid", "取得子公司付现", "negative"],
      ["otherInvestingCashPaid", "其他投资流出", "negative"],
      ["capitalContributionsReceived", "吸收投资收现", "positive"],
      ["loansReceived", "取得借款", "positive"],
      ["bondsIssued", "发行债券收现", "positive"],
      ["otherFinancingCashReceived", "其他筹资流入", "positive"],
      ["debtRepaid", "偿还债务", "negative"],
      ["dividendsInterestPaid", "分红付息", "negative"],
      ["subsidiaryEquityPurchases", "购买子公司股权", "negative"],
      ["otherFinancingCashPaid", "其他筹资流出", "negative"]
    ]
  }
];

const STATEMENT_COLORS = {
  positive: "#18a9e6",
  negative: "#ef4444"
};

const BALANCE_SECTIONS = [
  {
    id: "current-assets",
    title: "流动与经营资产",
    group: "positive",
    items: [
      ["cash", "货币资金"],
      ["tradingFinancialAssets", "交易性金融资产"],
      ["derivativeFinancialAssets", "衍生金融资产"],
      ["notesReceivable", "应收票据"],
      ["accountsReceivable", "应收账款"],
      ["financeReceivable", "应收款项融资"],
      ["prepayments", "预付款项"],
      ["otherReceivables", "其他应收款"],
      ["inventory", "存货"],
      ["contractAssets", "合同资产"],
      ["heldForSaleAssets", "持有待售资产"],
      ["currentPortionNoncurrentAssets", "一年内到期非流动资产"],
      ["otherCurrentAssets", "其他流动资产"]
    ]
  },
  {
    id: "long-term-assets",
    title: "长期资产",
    group: "positive",
    items: [
      ["fixedAssets", "固定资产"],
      ["constructionInProgress", "在建工程"],
      ["rightOfUseAssets", "使用权资产"],
      ["intangibleAssets", "无形资产"],
      ["goodwill", "商誉"],
      ["developmentCosts", "开发支出"],
      ["longTermPrepaidExpenses", "长期待摊费用"],
      ["investmentProperties", "投资性房地产"],
      ["longTermReceivables", "长期应收款"],
      ["debtInvestments", "债权投资"],
      ["otherDebtInvestments", "其他债权投资"],
      ["otherEquityInvestments", "其他权益工具投资"],
      ["otherNoncurrentFinancialAssets", "其他非流动金融资产"],
      ["longTermEquityInvestment", "长期股权投资"],
      ["deferredTaxAssets", "递延所得税资产"],
      ["otherNoncurrentAssets", "其他非流动资产"]
    ]
  },
  {
    id: "operating-liabilities",
    title: "经营性负债",
    group: "negative",
    items: [
      ["tradingFinancialLiabilities", "交易性金融负债"],
      ["derivativeFinancialLiabilities", "衍生金融负债"],
      ["notesPayable", "应付票据"],
      ["accountsPayable", "应付账款"],
      ["contractLiabilities", "合同负债"],
      ["employeeCompensationPayable", "应付职工薪酬"],
      ["taxesPayable", "应交税费"],
      ["otherPayables", "其他应付款"],
      ["heldForSaleLiabilities", "持有待售负债"],
      ["otherCurrentLiabilities", "其他流动负债"],
      ["currentProvisions", "流动预计负债"],
      ["noncurrentProvisions", "预计负债"],
      ["deferredTaxLiabilities", "递延所得税负债"],
      ["deferredIncome", "递延收益"]
    ]
  },
  {
    id: "financing-liabilities",
    title: "有息与刚性负债",
    group: "negative",
    items: [
      ["shortTermLoans", "短期借款"],
      ["currentPortionNoncurrentLiabilities", "一年内到期非流动负债"],
      ["longTermDebt", "长期债务"],
      ["longTermPayables", "长期应付款"],
      ["specialPayables", "专项应付款"],
      ["leaseLiabilities", "租赁负债"]
    ]
  }
];

const CASHFLOW_SECTIONS = [
  {
    id: "operating",
    title: "经营活动",
    resultKey: "operatingCashFlow",
    resultLabel: "经营现金流净额",
    items: [
      ["cashReceivedFromSales", "销售收现", "inflow"],
      ["taxRefundsReceived", "税费返还", "inflow"],
      ["otherOperatingCashReceived", "其他经营流入", "inflow"],
      ["cashPaidForGoods", "采购付款", "outflow"],
      ["cashPaidToEmployees", "职工付款", "outflow"],
      ["taxesPaid", "支付税费", "outflow"],
      ["otherOperatingCashPaid", "其他经营流出", "outflow"]
    ]
  },
  {
    id: "investing",
    title: "投资活动",
    resultKey: "investingCashFlow",
    resultLabel: "投资现金流净额",
    items: [
      ["investmentWithdrawals", "收回投资", "inflow"],
      ["investmentIncomeCash", "投资收益收现", "inflow"],
      ["assetDisposalCashReceived", "处置资产收现", "inflow"],
      ["subsidiaryDisposalCashReceived", "处置子公司收现", "inflow"],
      ["otherInvestingCashReceived", "其他投资流入", "inflow"],
      ["capex", "资本开支", "outflow"],
      ["investmentsPaid", "投资支付", "outflow"],
      ["subsidiaryAcquisitionCashPaid", "收购子公司付现", "outflow"],
      ["otherInvestingCashPaid", "其他投资流出", "outflow"]
    ]
  },
  {
    id: "financing",
    title: "筹资活动",
    resultKey: "financingCashFlow",
    resultLabel: "筹资现金流净额",
    items: [
      ["capitalContributionsReceived", "吸收投资", "inflow"],
      ["loansReceived", "取得借款", "inflow"],
      ["bondsIssued", "发行债券", "inflow"],
      ["otherFinancingCashReceived", "其他筹资流入", "inflow"],
      ["debtRepaid", "偿还债务", "outflow"],
      ["dividendsInterestPaid", "分红付息", "outflow"],
      ["subsidiaryEquityPurchases", "购买子公司股权", "outflow"],
      ["otherFinancingCashPaid", "其他筹资流出", "outflow"]
    ]
  }
];

function statementMoneyDisplay(value, payload) {
  if (value == null || value === "") return "--";
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  const scaled = number / (payload.unitDivisor || 1);
  const displayNumber = (amount) => amount.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  if (number === 0 || Math.abs(scaled) >= 0.01) return `${displayNumber(scaled)}${payload.unitLabel || ""}`;
  if (payload.currency === "CNY" && Math.abs(number) >= 10000) return `${displayNumber(number / 10000)}万元`;
  if (payload.currency === "USD" && Math.abs(number) >= 1000000) return `${displayNumber(number / 1000000)}百万美元`;
  if (payload.currency === "USD" && Math.abs(number) >= 1000) return `${displayNumber(number / 1000)}千美元`;
  return `${displayNumber(number)}${payload.currency === "CNY" ? "元" : payload.currency === "USD" ? "美元" : ""}`;
}

function statementAxisDisplay(value, payload) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "--";
  const scaled = number / (payload.unitDivisor || 1);
  const absolute = Math.abs(scaled);
  const maximumFractionDigits = absolute >= 100 ? 0 : absolute >= 10 ? 1 : 2;
  return scaled.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits });
}

function cashflowStatementContent() {
  return `<div class="cashflow-kpi-grid" id="statement-cashflow-kpis"></div>
    <div class="cashflow-section-grid">
      ${CASHFLOW_SECTIONS.map((section) => `<section class="cashflow-subchart-card">
        <h4>${section.title}</h4>
        <div class="cashflow-subchart" id="financial-cashflow-${section.id}" role="img" aria-label="${section.title}现金流瀑布图"></div>
      </section>`).join("")}
      <section class="cashflow-subchart-card is-wide">
        <h4>现金净变动桥</h4>
        <div class="cashflow-subchart is-summary" id="financial-cashflow-summary" role="img" aria-label="现金净变动桥"></div>
      </section>
    </div>`;
}

function balanceStatementContent() {
  return `<div class="balance-kpi-grid" id="statement-balance-kpis"></div>
    <div class="balance-section-grid">
      ${BALANCE_SECTIONS.map((section) => `<section class="balance-subchart-card">
        <h4>${section.title}</h4>
        <div class="balance-subchart" id="financial-balance-${section.id}" role="img" aria-label="${section.title}绝对金额柱状图"></div>
      </section>`).join("")}
    </div>
    <p class="balance-coverage-note">柱状图仅展示期末绝对金额；有息负债按当前结构化数据可取得的短期借款、一年内到期负债和租赁负债展示，缺失长期借款或应付债券时不作完整净负债判断。</p>`;
}

function statementModuleHtml(points) {
  const periodPoints = points.slice(-STATEMENT_PERIOD_LIMIT);
  return `<section class="statement-comparison chart-card is-wide" aria-label="三大财务报表季度构成">
    <div class="statement-comparison-heading">
      <div>
        <span class="section-kicker">最新财报拆解</span>
        <h2>三大报表构成对比</h2>
        <p>点击季度节点切换；柱高和标签均表示当期绝对金额。</p>
        <div class="statement-color-key"><span><i class="is-positive"></i>资产 / 收入 / 流入</span><span><i class="is-negative"></i>负债 / 费用 / 流出</span></div>
        <p class="statement-data-coverage" id="statement-data-coverage" hidden></p>
      </div>
      <strong id="statement-selected-period">${pointLabel(periodPoints[periodPoints.length - 1] || {})}</strong>
    </div>
    <div class="statement-periods" role="list" aria-label="选择报告季度">
      ${periodPoints.map((point, index) => `<button class="statement-period-node${index === periodPoints.length - 1 ? " is-active" : ""}" type="button" data-statement-index="${index}" aria-pressed="${index === periodPoints.length - 1 ? "true" : "false"}"><i aria-hidden="true"></i><span>${pointLabel(point)}</span></button>`).join("")}
    </div>
    <div class="statement-chart-grid">
      ${STATEMENT_DEFINITIONS.map((definition) => `<section class="statement-chart-card">
        <div><h3>${definition.title}</h3><span>${definition.caption}</span></div>
        ${definition.id === "income" ? '<div class="income-kpi-grid" id="statement-income-kpis"></div>' : ""}
        ${definition.id === "balance" ? balanceStatementContent() : ""}
        ${definition.id === "cashflow"
          ? cashflowStatementContent()
          : definition.id === "balance"
            ? ""
            : `<div class="statement-chart-viewport"><div class="statement-chart" id="financial-statement-${definition.id}" style="min-width:1280px" role="img" aria-label="${definition.title}明细柱状图"></div></div>`}
      </section>`).join("")}
    </div>
    <p class="statement-footnote">利润表以关键汇总节点串起利润形成路径；资产负债表按资产性质和负债来源分组；现金流量表拆分三类活动。所有柱高和标签均为绝对金额，诊断卡的比率仅用于解释质量，缺失科目自动隐藏。</p>
  </section>`;
}

function incomeGrossProfit(point) {
  const disclosed = financialValue(point, "grossProfit");
  if (disclosed != null) return disclosed;
  const revenue = financialValue(point, "revenue");
  const operatingCost = financialValue(point, "operatingCost");
  return revenue != null && operatingCost != null ? revenue - operatingCost : null;
}

function incomeWaterfallRows(payload, point) {
  const rows = [];
  let current = 0;
  const result = (key, label, value) => {
    if (value == null) return;
    current = value;
    rows.push({ key, label, kind: "result", start: 0, end: value, value, display: statementMoneyDisplay(value, payload), color: "#18a9e6" });
  };
  const change = (key, label, value, mode = "signed") => {
    if (value == null) return;
    const delta = mode === "deduct" ? -Math.abs(value) : Number(value);
    const start = current;
    current += delta;
    rows.push({
      key,
      label,
      kind: delta < 0 ? "deduction" : "addition",
      start,
      end: current,
      value: delta,
      display: statementMoneyDisplay(mode === "deduct" ? Math.abs(value) : value, payload),
      color: delta < 0 ? "#ef4444" : "#18a9e6"
    });
  };

  result("revenue", "营业收入", financialValue(point, "revenue"));
  change("operatingCost", "营业成本", financialValue(point, "operatingCost"), "deduct");
  result("grossProfit", "毛利润", incomeGrossProfit(point));
  change("taxesAndSurcharges", "税金及附加", financialValue(point, "taxesAndSurcharges"), "deduct");
  const salesExpense = financialValue(point, "salesExpense");
  const managementExpense = financialValue(point, "managementExpense");
  change("salesExpense", "销售费用", salesExpense, "deduct");
  change("managementExpense", "管理费用", managementExpense, "deduct");
  if (salesExpense == null && managementExpense == null) {
    change("sellingGeneralAdministrativeExpense", "销售及管理费用", financialValue(point, "sellingGeneralAdministrativeExpense"), "deduct");
  }
  change("researchExpense", "研发费用", financialValue(point, "researchExpense"), "deduct");
  if (payload.market !== "us") change("financeExpense", "财务费用", financialValue(point, "financeExpense"), "deduct");
  change("otherIncome", "其他收益", financialValue(point, "otherIncome"));
  if (payload.market !== "us") {
    change("investmentIncome", "投资收益", financialValue(point, "investmentIncome"));
    change("fairValueChangeIncome", "公允价值变动", financialValue(point, "fairValueChangeIncome"));
  }
  change("assetImpairmentIncome", "资产减值", financialValue(point, "assetImpairmentIncome"));
  change("creditImpairmentIncome", "信用减值", financialValue(point, "creditImpairmentIncome"));
  const operatingProfit = financialValue(point, "operatingProfit");
  if (payload.market === "us" && operatingProfit != null && rows.length) {
    const residual = operatingProfit - current;
    if (Math.abs(residual) > Math.max(1, Math.abs(operatingProfit) * 0.00001)) {
      change(
        "unclassifiedOperatingItems",
        residual < 0 ? "其他未拆分营业成本及费用" : "其他未拆分营业收益",
        residual
      );
    }
  }
  result("operatingProfit", "营业利润", operatingProfit);
  if (payload.market === "us") {
    const otherIncomeExpenseNet = financialValue(point, "otherIncomeExpenseNet");
    if (otherIncomeExpenseNet != null) {
      change("otherIncomeExpenseNet", "其他收入（费用）净额", otherIncomeExpenseNet);
    } else {
      change("financeExpense", "利息费用", financialValue(point, "financeExpense"), "deduct");
      change("interestIncome", "利息收入", financialValue(point, "interestIncome"));
      change("investmentIncome", "投资收益", financialValue(point, "investmentIncome"));
      change("fairValueChangeIncome", "公允价值变动", financialValue(point, "fairValueChangeIncome"));
      change("nonOperatingIncome", "其他非经营性收入（费用）", financialValue(point, "nonOperatingIncome"));
    }
  } else {
    change("nonOperatingIncome", "营业外收入", financialValue(point, "nonOperatingIncome"));
    change("nonOperatingExpense", "营业外支出", financialValue(point, "nonOperatingExpense"), "deduct");
  }
  result("totalProfit", "利润总额", financialValue(point, "totalProfit"));
  change("incomeTaxExpense", "所得税", financialValue(point, "incomeTaxExpense"), "deduct");
  result("netProfit", "净利润", financialValue(point, "netProfit") ?? financialValue(point, "netIncome"));
  result("netIncome", "归母净利润", financialValue(point, "netIncome"));
  result("deductedNetIncome", "扣非净利润", financialValue(point, "deductedNetIncome"));
  return rows;
}

function ratioValue(numerator, denominator) {
  if (numerator == null || denominator == null) return null;
  const top = Number(numerator);
  const bottom = Number(denominator);
  return Number.isFinite(top) && Number.isFinite(bottom) && Math.abs(bottom) > 0 ? top / bottom : null;
}

function percentDisplay(value) {
  return value == null || !Number.isFinite(Number(value)) ? "--" : `${(Number(value) * 100).toFixed(1)}%`;
}

function growthRate(current, prior) {
  if (current == null || prior == null || Math.abs(Number(prior)) < 0.000001) return null;
  return (Number(current) - Number(prior)) / Math.abs(Number(prior));
}

function assessment(level, label, reason) {
  return { level, label, reason };
}

function assessmentCardsHtml(cards) {
  return cards.map(([label, value, detail, result]) => `<div class="is-${result.level}" title="${result.reason}">
    <div class="statement-kpi-head"><span>${label}</span><em>${result.label}</em></div>
    <strong>${value}</strong>
    <small>${detail}</small>
    <p>${result.reason}</p>
  </div>`).join("");
}

function renderIncomeKpis(payload, point, allPoints) {
  const container = document.getElementById("statement-income-kpis");
  if (!container) return;
  const revenue = financialValue(point, "revenue");
  const grossProfit = incomeGrossProfit(point);
  const operatingProfit = financialValue(point, "operatingProfit");
  const netIncome = financialValue(point, "netIncome");
  const deductedNetIncome = financialValue(point, "deductedNetIncome");
  const otherIncomeExpenseNet = financialValue(point, "otherIncomeExpenseNet");
  const totalProfit = financialValue(point, "totalProfit");
  const prior = allPoints.find((candidate) => candidate.year === point.year - 1 && candidate.quarter === point.quarter);
  const priorRevenue = financialValue(prior, "revenue");
  const priorGrossProfit = incomeGrossProfit(prior || {});
  const priorOperatingProfit = financialValue(prior, "operatingProfit");
  const priorNetIncome = financialValue(prior, "netIncome");
  const revenueYoy = growthRate(revenue, priorRevenue);
  const grossMargin = ratioValue(grossProfit, revenue);
  const priorGrossMargin = ratioValue(priorGrossProfit, priorRevenue);
  const grossMarginDelta = grossMargin != null && priorGrossMargin != null ? grossMargin - priorGrossMargin : null;
  const operatingMargin = ratioValue(operatingProfit, revenue);
  const priorOperatingMargin = ratioValue(priorOperatingProfit, priorRevenue);
  const operatingMarginDelta = operatingMargin != null && priorOperatingMargin != null ? operatingMargin - priorOperatingMargin : null;
  const netIncomeYoy = growthRate(netIncome, priorNetIncome);
  const deductedCoverage = ratioValue(deductedNetIncome, netIncome);
  const otherIncomeShare = ratioValue(otherIncomeExpenseNet, totalProfit);
  const revenueStatus = revenue == null
    ? assessment("neutral", "待判断", "缺少营业收入")
    : revenue < 0
      ? assessment("bad", "较差", "营业收入为负，需要核对数据口径")
      : revenueYoy == null
        ? assessment("neutral", "待判断", "缺少去年同期收入")
        : revenueYoy >= 0
          ? assessment("good", "较好", "营业收入同比增长")
          : revenueYoy > -0.1
            ? assessment("watch", "关注", "营业收入同比小幅回落")
            : assessment("bad", "较差", "营业收入同比下降超过 10% ");
  const grossProfitStatus = grossProfit == null
    ? assessment("neutral", "待判断", "缺少毛利润或营业成本")
    : grossProfit < 0
      ? assessment("bad", "较差", "毛利润为负")
      : grossMarginDelta == null
        ? assessment("neutral", "待判断", "缺少去年同期毛利率")
        : grossMarginDelta >= 0
          ? assessment("good", "较好", "毛利率同比改善或持平")
          : grossMarginDelta > -0.03
            ? assessment("watch", "关注", "毛利率同比小幅下降")
            : assessment("bad", "较差", "毛利率同比下降超过 3 个百分点");
  const operatingProfitStatus = operatingProfit == null
    ? assessment("neutral", "待判断", "缺少营业利润")
    : operatingProfit < 0
      ? assessment("bad", "较差", "主营经营利润为负")
      : operatingMarginDelta == null
        ? assessment("neutral", "待判断", "缺少去年同期营业利润率")
        : operatingMarginDelta >= 0
          ? assessment("good", "较好", "营业利润率同比改善或持平")
          : operatingMarginDelta > -0.03
            ? assessment("watch", "关注", "营业利润率同比小幅下降")
            : assessment("bad", "较差", "营业利润率同比下降超过 3 个百分点");
  const netIncomeStatus = netIncome == null
    ? assessment("neutral", "待判断", "缺少归母净利润")
    : netIncome < 0
      ? assessment("bad", "较差", "归母净利润为负")
      : netIncomeYoy == null
        ? assessment("neutral", "待判断", "缺少去年同期归母净利润")
        : netIncomeYoy >= 0
          ? assessment("good", "较好", "归母净利润同比增长")
          : netIncomeYoy > -0.2
            ? assessment("watch", "关注", "归母净利润同比回落")
            : assessment("bad", "较差", "归母净利润同比下降超过 20% ");
  const deductedStatus = deductedNetIncome == null
    ? assessment("neutral", "待判断", "缺少扣非净利润")
    : deductedNetIncome < 0
      ? assessment("bad", "较差", "扣非净利润为负，核心盈利承压")
      : deductedCoverage == null
        ? assessment("neutral", "待判断", "归母利润非正或口径不可比")
        : deductedCoverage >= 0.8
          ? assessment("good", "较好", "扣非利润覆盖归母利润 80% 以上")
          : deductedCoverage >= 0.5
            ? assessment("watch", "关注", "扣非利润与归母利润存在明显差距")
            : assessment("bad", "较差", "扣非利润不足归母利润的一半");
  const otherIncomeStatus = otherIncomeExpenseNet == null
    ? assessment("neutral", "待判断", "缺少其他收入（费用）净额")
    : Math.abs(otherIncomeShare ?? 0) >= 0.3
      ? assessment("watch", "关注", "非经营性项目对税前利润影响较大")
      : Math.abs(otherIncomeShare ?? 0) >= 0.1
        ? assessment("watch", "关注", "非经营性项目对税前利润有一定影响")
        : assessment("good", "较好", "税前利润主要由营业利润贡献");
  const cards = [
    ["营业收入", statementMoneyDisplay(revenue, payload), `同比 ${percentDisplay(revenueYoy)}`, revenueStatus],
    ["毛利润", statementMoneyDisplay(grossProfit, payload), `毛利率 ${percentDisplay(grossMargin)}`, grossProfitStatus],
    ["营业利润", statementMoneyDisplay(operatingProfit, payload), `营业利润率 ${percentDisplay(operatingMargin)}`, operatingProfitStatus],
    ["归母净利润", statementMoneyDisplay(netIncome, payload), `同比 ${percentDisplay(netIncomeYoy)}`, netIncomeStatus],
    payload.market === "us"
      ? ["其他收入净额", statementMoneyDisplay(otherIncomeExpenseNet, payload), `占税前 ${percentDisplay(otherIncomeShare)}`, otherIncomeStatus]
      : ["扣非净利润", statementMoneyDisplay(deductedNetIncome, payload), `占归母 ${percentDisplay(deductedCoverage)}`, deductedStatus]
  ];
  container.innerHTML = assessmentCardsHtml(cards);
}

function renderBalanceKpis(payload, point, allPoints) {
  const container = document.getElementById("statement-balance-kpis");
  if (!container) return;
  const prior = allPoints.find((candidate) => candidate.year === point.year - 1 && candidate.quarter === point.quarter);
  const cash = financialValue(point, "cash");
  const currentRatio = financialValue(point, "currentRatio");
  const totalAssets = financialValue(point, "totalAssets");
  const totalLiabilities = financialValue(point, "totalLiabilities");
  const debtAssetRatio = financialValue(point, "debtAssetRatio") ?? ratioValue(totalLiabilities, totalAssets);
  const shortTermDebt = [
    financialValue(point, "shortTermLoans"),
    financialValue(point, "currentPortionNoncurrentLiabilities")
  ].filter((value) => value != null).reduce((sum, value) => sum + Math.max(0, Number(value)), 0);
  const cashCoverage = shortTermDebt > 0 ? ratioValue(cash, shortTermDebt) : null;
  const accountsReceivable = financialValue(point, "accountsReceivable");
  const inventory = financialValue(point, "inventory");
  const revenue = financialValue(point, "revenue");
  const receivableGrowth = growthRate(accountsReceivable, financialValue(prior, "accountsReceivable"));
  const inventoryGrowth = growthRate(inventory, financialValue(prior, "inventory"));
  const revenueGrowth = growthRate(revenue, financialValue(prior, "revenue"));
  const assetGrowth = growthRate(totalAssets, financialValue(prior, "totalAssets"));
  const leverageStatus = debtAssetRatio == null
    ? assessment("neutral", "待判断", "缺少资产负债率")
    : debtAssetRatio <= 0.5
      ? assessment("good", "较好", "资产负债率不高于 50% 的通用观察线")
      : debtAssetRatio <= 0.7
        ? assessment("watch", "关注", "资产负债率高于 50%，需结合行业判断")
        : assessment("bad", "较差", "资产负债率高于 70% 的通用风险线");
  const currentRatioStatus = currentRatio == null
    ? assessment("neutral", "待判断", "缺少流动比率")
    : currentRatio >= 1.5
      ? assessment("good", "较好", "流动资产对流动负债缓冲较充足")
      : currentRatio >= 1
        ? assessment("watch", "关注", "流动比率介于 1 至 1.5 倍")
        : assessment("bad", "较差", "流动比率低于 1 倍");
  const cashCoverageStatus = cashCoverage == null
    ? assessment("neutral", "待判断", shortTermDebt > 0 ? "缺少货币资金" : "未取得可比短期债务口径")
    : cashCoverage >= 1
      ? assessment("good", "较好", "货币资金能够覆盖已披露短期债务")
      : cashCoverage >= 0.5
        ? assessment("watch", "关注", "货币资金覆盖已披露短期债务不足 1 倍")
        : assessment("bad", "较差", "货币资金覆盖已披露短期债务不足 0.5 倍");
  const workingCapitalStatus = (value, metricGrowth, label) => {
    if (value == null || metricGrowth == null || revenueGrowth == null) return assessment("neutral", "待判断", `缺少${label}或可比收入数据`);
    const gap = metricGrowth - revenueGrowth;
    if (gap > 0.2) return assessment("bad", "较差", `${label}增速超过营收增速 20 个百分点以上`);
    if (gap > 0.05) return assessment("watch", "关注", `${label}增速快于营收，需要观察资金占用`);
    return assessment("good", "较好", `${label}增速未明显快于营收`);
  };
  const assetEfficiencyStatus = assetGrowth == null || revenueGrowth == null
    ? assessment("neutral", "待判断", "缺少资产或可比收入数据")
    : assetGrowth - revenueGrowth > 0.2
      ? assessment("bad", "较差", "资产增速超过营收增速 20 个百分点以上")
      : assetGrowth - revenueGrowth > 0.05
        ? assessment("watch", "关注", "资产扩张快于营收增长")
        : assessment("good", "较好", "资产扩张未明显快于营收增长");
  const cards = [
    ["杠杆水平", percentDisplay(debtAssetRatio), "资产负债率 · 通用阈值", leverageStatus],
    ["流动性", currentRatio == null ? "--" : `${currentRatio.toFixed(2)}x`, "流动资产 / 流动负债", currentRatioStatus],
    ["现金短债覆盖", cashCoverage == null ? "--" : `${cashCoverage.toFixed(2)}x`, `现金 ${statementMoneyDisplay(cash, payload)} · 短债 ${statementMoneyDisplay(shortTermDebt || null, payload)}`, cashCoverageStatus],
    ["应收占用", statementMoneyDisplay(accountsReceivable, payload), `应收同比 ${percentDisplay(receivableGrowth)} · 营收同比 ${percentDisplay(revenueGrowth)}`, workingCapitalStatus(accountsReceivable, receivableGrowth, "应收")],
    ["存货占用", statementMoneyDisplay(inventory, payload), `存货同比 ${percentDisplay(inventoryGrowth)} · 营收同比 ${percentDisplay(revenueGrowth)}`, workingCapitalStatus(inventory, inventoryGrowth, "存货")],
    ["资产扩张效率", percentDisplay(assetGrowth), `资产同比 ${percentDisplay(assetGrowth)} · 营收同比 ${percentDisplay(revenueGrowth)}`, assetEfficiencyStatus]
  ];
  container.innerHTML = assessmentCardsHtml(cards);
}

function renderStatementCoverage(payload, point) {
  const container = document.getElementById("statement-data-coverage");
  if (!container) return;
  const coverage = point?.statementCoverage;
  if (payload.market !== "us" || !coverage) {
    container.hidden = true;
    container.textContent = "";
    return;
  }
  const label = (key, title) => {
    const item = coverage[key];
    return item ? `${title} ${item.available}/${item.total}` : `${title} --`;
  };
  container.hidden = false;
  container.textContent = `SEC 标准字段覆盖：${label("income", "利润表")} · ${label("balance", "资产负债表")} · ${label("cashflow", "现金流量表")}。缺失科目不估算，年度数据不冒充单季。`;
}

function statementRows(payload, point, definition) {
  const rows = definition.metrics
    .map(([key, label, group, transform]) => {
      const rawValue = financialValue(point, key);
      if (rawValue == null) return null;
      const value = transform ? transform(rawValue) : rawValue;
      return { key, label, group, value, display: statementMoneyDisplay(value, payload) };
    })
    .filter(Boolean);
  return rows;
}

function balanceSectionRows(payload, point, section) {
  return section.items
    .map(([key, label]) => {
      const value = financialValue(point, key);
      if (value == null) return null;
      return {
        key,
        categoryLabel: label,
        value: Math.abs(Number(value)),
        display: statementMoneyDisplay(Math.abs(Number(value)), payload)
      };
    })
    .filter(Boolean);
}

function balanceBarOption(payload, point, section) {
  const rows = balanceSectionRows(payload, point, section);
  return {
    animationDuration: 320,
    grid: { left: 122, right: 82, top: 18, bottom: 34 },
    tooltip: {
      trigger: "item",
      appendToBody: true,
      formatter: ({ data }) => `${data.categoryLabel}<br><strong>${data.display}</strong>`
    },
    xAxis: {
      type: "value",
      min: 0,
      name: payload.unitLabel,
      axisLabel: { color: "#667085", formatter: (value) => statementAxisDisplay(value, payload) },
      splitLine: { lineStyle: { color: "#e5eaf1" } }
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: rows.map((row) => row.categoryLabel),
      axisTick: { show: false },
      axisLabel: { color: "#344054", fontSize: 10, fontWeight: 700 }
    },
    series: [{
      type: "bar",
      barMaxWidth: 22,
      data: rows.map((row) => ({
        ...row,
        itemStyle: { color: STATEMENT_COLORS[section.group], borderRadius: [0, 4, 4, 0] },
        label: {
          show: true,
          position: "right",
          color: "#344054",
          fontSize: 10,
          fontWeight: 700,
          formatter: ({ data }) => data.display
        }
      }))
    }],
    graphic: rows.length ? [] : [{
      type: "text",
      left: "center",
      top: "middle",
      style: { text: `该季度暂无${section.title}明细`, fill: "#98a2b3", fontSize: 12 }
    }]
  };
}

function waterfallOption(payload, rows, options = {}) {
  return {
    animationDuration: 360,
    grid: options.grid || { left: 72, right: 30, top: 62, bottom: 112, containLabel: false },
    tooltip: {
      trigger: "item",
      appendToBody: true,
      formatter: ({ data }) => `${data.kind === "deduction" ? "扣减" : data.kind === "addition" ? "增加" : "关键节点"} · ${data.label}<br><strong>${data.display}</strong>`
    },
    xAxis: {
      type: "category",
      data: rows.map((row) => row.label),
      axisTick: { alignWithLabel: true },
      axisLabel: { rotate: options.rotate ?? 38, color: "#344054", fontSize: options.fontSize || 11, fontWeight: 700, interval: 0 }
    },
    yAxis: {
      type: "value",
      name: payload.unitLabel,
      axisLabel: {
        color: "#667085",
        formatter: options.preciseAxis
          ? (value) => statementAxisDisplay(value, payload)
          : moneyAxisFormatter(payload)
      },
      splitLine: { lineStyle: { color: "#e5eaf1" } }
    },
    series: [{
      type: "custom",
      name: "利润形成桥",
      encode: { x: 0, y: [1, 2] },
      data: rows.map((row, index) => ({ ...row, value: [index, row.start, row.end] })),
      renderItem(params, api) {
        const row = rows[params.dataIndex];
        const start = api.coord([params.dataIndex, row.start]);
        const end = api.coord([params.dataIndex, row.end]);
        const bandWidth = Math.abs(api.size([1, 0])[0]);
        const width = Math.min(42, Math.max(18, bandWidth * 0.56));
        const top = Math.min(start[1], end[1]);
        const bottom = Math.max(start[1], end[1]);
        const height = Math.max(2, bottom - top);
        const children = [{
          type: "rect",
          shape: { x: start[0] - width / 2, y: top, width, height },
          style: { fill: row.color },
          emphasis: { style: { opacity: 0.82 } }
        }, {
          type: "text",
          style: {
            x: start[0],
            y: row.kind === "deduction" ? bottom + 8 : top - 8,
            text: row.display,
            textAlign: "center",
            textVerticalAlign: row.kind === "deduction" ? "top" : "bottom",
            fill: "#344054",
            font: "700 11px sans-serif"
          }
        }];
        if (params.dataIndex < rows.length - 1) {
          const next = api.coord([params.dataIndex + 1, row.end]);
          children.push({
            type: "line",
            shape: { x1: start[0] + width / 2, y1: end[1], x2: next[0] - width / 2, y2: end[1] },
            style: { stroke: "#b8c4d4", lineWidth: 1, lineDash: [3, 3] }
          });
        }
        return { type: "group", children };
      }
    }],
    graphic: rows.length ? [] : [{ type: "text", left: "center", top: "middle", style: { text: options.emptyText || "该季度暂无数据", fill: "#98a2b3", fontSize: 12 } }]
  };
}

function incomeWaterfallOption(payload, point) {
  return waterfallOption(payload, incomeWaterfallRows(payload, point), {
    emptyText: "该季度暂无利润表数据"
  });
}

function cashflowSectionRows(payload, point, section) {
  const rows = [];
  let current = 0;
  for (const [key, label, direction] of section.items) {
    const raw = financialValue(point, key);
    if (raw == null || Math.abs(raw) < 0.000001) continue;
    const delta = direction === "outflow" ? -Math.abs(raw) : Math.abs(raw);
    const start = current;
    current += delta;
    rows.push({
      key,
      label,
      kind: delta < 0 ? "deduction" : "addition",
      start,
      end: current,
      value: delta,
      display: statementMoneyDisplay(Math.abs(raw), payload),
      color: delta < 0 ? "#ef4444" : "#18a9e6"
    });
  }
  const resultValue = financialValue(point, section.resultKey);
  if (rows.length && resultValue != null) {
    const residual = resultValue - current;
    if (Math.abs(residual) > Math.max(1, Math.abs(resultValue) * 0.00001)) {
      const start = current;
      current += residual;
      rows.push({
        key: `${section.id}Unclassified`,
        label: residual < 0 ? "其他未拆分流出" : "其他未拆分流入",
        kind: residual < 0 ? "deduction" : "addition",
        start,
        end: current,
        value: residual,
        display: statementMoneyDisplay(Math.abs(residual), payload),
        color: residual < 0 ? "#ef4444" : "#18a9e6"
      });
    }
  }
  if (resultValue != null) {
    rows.push({
      key: section.resultKey,
      label: section.resultLabel,
      kind: "result",
      start: 0,
      end: resultValue,
      value: resultValue,
      display: statementMoneyDisplay(resultValue, payload),
      color: resultValue < 0 ? "#ef4444" : "#18a9e6"
    });
  }
  return rows;
}

function cashflowSummaryRows(payload, point) {
  const rows = [];
  let current = 0;
  const result = (key, label, value) => {
    if (value == null) return;
    current = value;
    rows.push({ key, label, kind: "result", start: 0, end: value, value, display: statementMoneyDisplay(value, payload), color: value < 0 ? "#ef4444" : "#18a9e6" });
  };
  const change = (key, label, value) => {
    if (value == null) return;
    const start = current;
    current += value;
    rows.push({ key, label, kind: value < 0 ? "deduction" : "addition", start, end: current, value, display: statementMoneyDisplay(value, payload), color: value < 0 ? "#ef4444" : "#18a9e6" });
  };
  result("operatingCashFlow", "经营净额", financialValue(point, "operatingCashFlow"));
  change("investingCashFlow", "投资净额", financialValue(point, "investingCashFlow"));
  change("financingCashFlow", "筹资净额", financialValue(point, "financingCashFlow"));
  change("exchangeRateEffect", "汇率影响", financialValue(point, "exchangeRateEffect"));
  result("netIncreaseInCash", "现金净增加额", financialValue(point, "netIncreaseInCash"));
  return rows;
}

function renderCashflowKpis(payload, point, allPoints) {
  const container = document.getElementById("statement-cashflow-kpis");
  if (!container) return;
  const operatingCashFlow = financialValue(point, "operatingCashFlow");
  const netIncome = financialValue(point, "netIncome");
  const capex = financialValue(point, "capex");
  const freeCashFlow = financialValue(point, "freeCashFlow");
  const netIncreaseInCash = financialValue(point, "netIncreaseInCash");
  const endingCash = financialValue(point, "endingCash") ?? financialValue(point, "cash");
  const prior = allPoints.find((candidate) => candidate.year === point.year - 1 && candidate.quarter === point.quarter);
  const priorOperatingCashFlow = financialValue(prior, "operatingCashFlow");
  const operatingCashFlowYoy = operatingCashFlow != null && priorOperatingCashFlow != null && Math.abs(priorOperatingCashFlow) > 0
    ? (operatingCashFlow - priorOperatingCashFlow) / Math.abs(priorOperatingCashFlow)
    : null;
  const cashConversion = ratioValue(operatingCashFlow, netIncome);
  const shortTermDebt = [
    financialValue(point, "shortTermLoans"),
    financialValue(point, "currentPortionNoncurrentLiabilities")
  ].filter((value) => value != null).reduce((sum, value) => sum + Math.max(0, value), 0);
  const cashCoverage = shortTermDebt > 0 ? ratioValue(endingCash, shortTermDebt) : null;
  const status = (level, label, reason) => ({ level, label, reason });
  const operatingStatus = operatingCashFlow == null
    ? status("neutral", "待判断", "缺少经营现金流")
    : operatingCashFlow < 0
      ? status("bad", "较差", "经营现金流为负")
      : operatingCashFlowYoy != null && operatingCashFlowYoy < 0
        ? status("watch", "关注", "经营现金流为正但同比回落")
        : status("good", "较好", "经营现金流为正且未明显恶化");
  const conversionStatus = cashConversion == null
    ? status("neutral", "待判断", "缺少可比利润或现金流")
    : cashConversion >= 1
      ? status("good", "较好", "经营现金流覆盖归母净利润")
      : cashConversion >= 0.7
        ? status("watch", "关注", "现金含量低于 1，需要观察回款")
        : status("bad", "较差", "现金含量低于 0.7，利润兑现偏弱");
  const freeCashStatus = freeCashFlow == null
    ? status("neutral", "待判断", "缺少自由现金流")
    : freeCashFlow > 0
      ? status("good", "较好", "经营现金流覆盖资本开支")
      : status("bad", "较差", "经营现金流不足以覆盖资本开支");
  const netIncreaseStatus = netIncreaseInCash == null
    ? status("neutral", "待判断", "缺少现金净增加额")
    : netIncreaseInCash > 0 && operatingCashFlow > 0
      ? status("good", "较好", "现金增加且有经营现金流支撑")
      : netIncreaseInCash > 0
        ? status("watch", "关注", "现金增加但经营现金流未提供支撑")
        : operatingCashFlow > 0
          ? status("watch", "关注", "经营现金流为正但投资筹资后现金减少")
          : status("bad", "较差", "现金减少且经营现金流不佳");
  const endingCashStatus = endingCash == null
    ? status("neutral", "待判断", "缺少期末现金")
    : shortTermDebt <= 0
      ? status("neutral", "中性", "未取得可比短期债务口径")
      : cashCoverage >= 1
        ? status("good", "较好", "现金能够覆盖短期债务")
        : cashCoverage >= 0.5
          ? status("watch", "关注", "现金对短期债务覆盖不足 1 倍")
          : status("bad", "较差", "现金对短期债务覆盖不足 0.5 倍");
  const cards = [
    ["经营现金流", statementMoneyDisplay(operatingCashFlow, payload), `同比 ${percentDisplay(operatingCashFlowYoy)}`, operatingStatus],
    ["现金含量", cashConversion == null ? "--" : `${cashConversion.toFixed(2)}x`, "经营现金流 / 归母净利润", conversionStatus],
    ["资本开支", statementMoneyDisplay(capex == null ? null : Math.abs(capex), payload), "需结合扩产回报判断", status("neutral", "中性", "资本开支本身不直接代表好坏")],
    ["自由现金流", statementMoneyDisplay(freeCashFlow, payload), "经营现金流 − 资本开支", freeCashStatus],
    ["现金净增加额", statementMoneyDisplay(netIncreaseInCash, payload), "经营 + 投资 + 筹资 + 汇率", netIncreaseStatus],
    ["期末现金", statementMoneyDisplay(endingCash, payload), cashCoverage == null ? "期末现金及现金等价物" : `现金 / 短期债务 ${cashCoverage.toFixed(2)}x`, endingCashStatus]
  ];
  container.innerHTML = cards.map(([label, value, detail, assessment]) => `<div class="is-${assessment.level}" title="${assessment.reason}">
    <div class="cashflow-kpi-head"><span>${label}</span><em>${assessment.label}</em></div>
    <strong>${value}</strong>
    <small>${detail}</small>
    <p>${assessment.reason}</p>
  </div>`).join("");
}

function statementChartOption(payload, point, definition) {
  if (definition.id === "income") return incomeWaterfallOption(payload, point);
  const rows = statementRows(payload, point, definition);
  return {
    animationDuration: 320,
    grid: { left: 72, right: 30, top: 56, bottom: 104, containLabel: false },
    tooltip: {
      trigger: "item",
      appendToBody: true,
      formatter: ({ data }) => `${data.categoryLabel}<br><strong>${data.display}</strong>`
    },
    xAxis: {
      type: "category",
      data: rows.map((row) => row.label),
      axisTick: { alignWithLabel: true },
      axisLabel: { rotate: 38, color: "#344054", fontSize: 11, fontWeight: 700, interval: 0 }
    },
    yAxis: {
      type: "value",
      name: payload.unitLabel,
      axisLabel: { color: "#667085", formatter: moneyAxisFormatter(payload) },
      splitLine: { lineStyle: { color: "#e5eaf1" } }
    },
    series: [{
      type: "bar",
      barMaxWidth: 34,
      data: rows.map((row) => ({
        ...row,
        categoryLabel: row.label,
        itemStyle: { color: STATEMENT_COLORS[row.group] || "#2563eb", borderRadius: row.value < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0] },
        label: {
          show: true,
          position: row.value < 0 ? "bottom" : "top",
          color: "#344054",
          fontSize: 11,
          fontWeight: 700,
          formatter: ({ data }) => data.display
        }
      }))
    }],
    graphic: rows.length ? [] : [{ type: "text", left: "center", top: "middle", style: { text: "该季度暂无可比项目", fill: "#98a2b3", fontSize: 12 } }]
  };
}

function initStatementComparison(payload, points) {
  const periodPoints = points.slice(-STATEMENT_PERIOD_LIMIT);
  const charts = STATEMENT_DEFINITIONS.flatMap((definition) => {
    if (definition.id === "balance") {
      return BALANCE_SECTIONS.map((section) => {
        const element = document.getElementById(`financial-balance-${section.id}`);
        return element ? { definition, section, chart: window.echarts.init(element, null, { renderer: "canvas" }) } : null;
      }).filter(Boolean);
    }
    if (definition.id === "cashflow") {
      const cashflowCharts = CASHFLOW_SECTIONS.map((section) => {
        const element = document.getElementById(`financial-cashflow-${section.id}`);
        return element ? { definition, section, chart: window.echarts.init(element, null, { renderer: "canvas" }) } : null;
      });
      const summaryElement = document.getElementById("financial-cashflow-summary");
      cashflowCharts.push(summaryElement ? { definition, section: { id: "summary" }, chart: window.echarts.init(summaryElement, null, { renderer: "canvas" }) } : null);
      return cashflowCharts.filter(Boolean);
    }
    const element = document.getElementById(`financial-statement-${definition.id}`);
    return element ? [{ definition, chart: window.echarts.init(element, null, { renderer: "canvas" }) }] : [];
  }).filter(Boolean);
  const renderPeriod = (index) => {
    const point = periodPoints[index] || periodPoints[periodPoints.length - 1];
    if (!point) return;
    document.querySelectorAll(".statement-period-node").forEach((button, buttonIndex) => {
      const active = buttonIndex === index;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    const label = document.getElementById("statement-selected-period");
    if (label) label.textContent = pointLabel(point);
    renderIncomeKpis(payload, point, points);
    renderBalanceKpis(payload, point, points);
    renderCashflowKpis(payload, point, points);
    renderStatementCoverage(payload, point);
    charts.forEach(({ definition, section, chart }) => {
      if (definition.id === "balance") {
        chart.setOption(balanceBarOption(payload, point, section), true);
        return;
      }
      if (definition.id !== "cashflow") {
        chart.setOption(statementChartOption(payload, point, definition), true);
        return;
      }
      const rows = section.id === "summary"
        ? cashflowSummaryRows(payload, point)
        : cashflowSectionRows(payload, point, section);
      chart.setOption(waterfallOption(payload, rows, {
        rotate: 32,
        fontSize: 10,
        preciseAxis: true,
        emptyText: `该季度暂无${section.title || "现金流"}明细`,
        grid: { left: 58, right: 18, top: 48, bottom: 84 }
      }), true);
    });
  };
  document.querySelectorAll(".statement-period-node").forEach((button) => {
    button.addEventListener("click", () => renderPeriod(Number(button.dataset.statementIndex)));
  });
  renderPeriod(periodPoints.length - 1);
  return charts.map(({ chart }) => chart);
}

export function disposeFinancialCharts() {
  state.financialCharts.forEach((chart) => chart.dispose());
  state.financialCharts = [];
}

export function renderFinancialCharts(payload, points) {
  disposeFinancialCharts();
  const forecastPoints = (payload.forecastPoints || [])
    .filter((point) => point?.year)
    .sort((a, b) => a.year - b.year || (a.quarter || 0) - (b.quarter || 0));
  const incomePoints = [...points, ...forecastPoints]
    .sort((a, b) => a.year - b.year || (a.quarter || 0) - (b.quarter || 0));
  const marketPoints = marketCapChartPoints(payload, incomePoints);
  const shareholderPoints = shareholderDisplayPoints(payload);
  const quarterCaption = payload.market === "us" ? "公司财年季度" : "季度";
  const quarterEndCaption = payload.market === "us" ? "公司财年季度末" : "季度末";
  const chartDefs = [
    {
      id: "financial-chart-market-cap",
      title: `市值与营收/净利润（${quarterCaption} + 业绩预告 + 最新市值）`,
      wide: true,
      points: marketPoints,
      yAxes: [
        { type: "value", name: `财报/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `市值/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, marketPoints, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, marketPoints, "netIncome", { type: "bar", color: "#10b981" }),
        financialForecastSeries(payload, marketPoints, "forecastRevenue", { name: "预告营收", metricKey: "revenue", type: "bar", color: "#60a5fa" }),
        financialForecastSeries(payload, marketPoints, "forecastNetIncome", { name: "预告归母净利润", metricKey: "netIncome", type: "bar", color: "#34d399" }),
        financialSeries(payload, marketPoints, "marketCap", {
          type: "line",
          yAxisIndex: 1,
          color: "#111827",
          // Forecast categories do not carry market-cap values. Keep the latest
          // market-cap snapshot connected to the last reported-quarter value.
          connectNulls: true
        })
      ]
    },
    ...(shareholderPoints.length
      ? [
          {
            id: "financial-chart-shareholders",
            title: "股东人数趋势",
            points: shareholderPoints,
            yAxes: [
              {
                type: "value",
                name: "户数",
                axisLabel: { formatter: countAxisFormatter },
                splitLine: { lineStyle: { color: "#edf1f7" } }
              }
            ],
            series: [
              financialSeries(payload, shareholderPoints, "shareholderCount", {
                type: "line",
                color: "#dc2626"
              })
            ]
          }
        ]
      : []),
    {
      id: "financial-chart-income",
      title: `营收与利润（${quarterCaption}，含业绩预告）`,
      points: incomePoints,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `利润/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "revenue", { type: "bar", color: "#2563eb" }),
        financialSeries(payload, points, "netIncome", { type: "line", yAxisIndex: 1, color: "#0f9f6e" }),
        financialSeries(payload, points, "operatingProfit", { type: "line", yAxisIndex: 1, color: "#c98500" }),
        financialForecastSeries(payload, incomePoints, "forecastRevenue", { name: "预告营收", metricKey: "revenue", type: "bar", color: "#60a5fa" }),
        financialForecastSeries(payload, incomePoints, "forecastNetIncome", { name: "预告归母净利润", metricKey: "netIncome", type: "line", yAxisIndex: 1, color: "#34d399" })
      ]
    },
    {
      id: "financial-chart-cash",
      title: `现金流、自由现金流与现金余额（${quarterCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: `现金余额/${payload.unitLabel}`, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "operatingCashFlow", { type: "bar", color: "#0891b2" }),
        financialSeries(payload, points, "freeCashFlow", { type: "bar", color: "#22c55e" }),
        financialSeries(payload, points, "cash", { type: "line", yAxisIndex: 1, color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-quality",
      title: `资产质量（${quarterEndCaption}）`,
      yAxes: [{ type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } }],
      series: [
        financialSeries(payload, points, "accountsReceivable", { type: "bar", color: "#ef4444" }),
        financialSeries(payload, points, "inventory", { type: "bar", color: "#f59e0b" }),
        financialSeries(payload, points, "contractLiabilities", { type: "line", color: "#7c3aed" })
      ]
    },
    {
      id: "financial-chart-debt",
      title: `总负债与资产负债率（${quarterEndCaption}）`,
      yAxes: [
        { type: "value", name: payload.unitLabel, axisLabel: { formatter: moneyAxisFormatter(payload) }, splitLine: { lineStyle: { color: "#edf1f7" } } },
        { type: "value", name: "比例", axisLabel: { formatter: percentAxisFormatter }, splitLine: { show: false } }
      ],
      series: [
        financialSeries(payload, points, "totalLiabilities", { type: "bar", color: "#64748b" }),
        financialSeries(payload, points, "debtAssetRatio", { type: "line", yAxisIndex: 1, color: "#111827" })
      ]
    }
  ];
  const [marketCapChart, ...otherCharts] = chartDefs;
  $("#financial-charts").innerHTML = [
    chartContainer(marketCapChart.title, marketCapChart.id, marketCapChart.wide),
    statementModuleHtml(points),
    ...otherCharts.map((chart) => chartContainer(chart.title, chart.id, chart.wide))
  ].join("");
  if (!window.echarts) {
    $("#financial-charts").innerHTML = '<div class="empty-cell">ECharts 加载失败，无法绘制图表。</div>';
    return;
  }
  state.financialCharts.push(...initStatementComparison(payload, points));
  chartDefs.forEach((definition) => {
    const element = document.getElementById(definition.id);
    if (!element) return;
    const chart = window.echarts.init(element, null, { renderer: "canvas" });
    chart.setOption(
      baseFinancialChartOption(
        definition.title,
        payload,
        definition.points || points,
        definition.yAxes,
        definition.series
      )
    );
    state.financialCharts.push(chart);
  });
}
