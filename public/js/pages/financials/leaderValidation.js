import { $, escapeHtml } from "../../core/dom.js";

function list(items = [], emptyText = "暂无") {
  const values = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!values.length) return `<p class="muted">${escapeHtml(emptyText)}</p>`;
  return `<ul>${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function safeItems(items = []) {
  return Array.isArray(items) ? items.filter(Boolean) : [];
}

function scoreClass(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "muted";
  if (number >= 78) return "good";
  if (number >= 60) return "watch";
  if (number >= 45) return "muted";
  return "bad";
}

function statusClass(status, score) {
  if (/不通过|先排雷/.test(status || "")) return "bad";
  if (/缺证据|待验证/.test(status || "")) return "muted";
  if (/部分/.test(status || "")) return "watch";
  return scoreClass(score);
}

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function detailRows(rows = []) {
  const values = rows.filter(([, value]) => hasText(value));
  if (!values.length) return "";
  return `<dl class="leader-structured-rows">${values.map(([label, value]) => `
    <div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`;
}

function structuredEvidence(section = {}) {
  const evidence = safeItems(section.evidence);
  const missing = safeItems(section.missingEvidence);
  const risks = safeItems(section.risks);
  if (!evidence.length && !missing.length && !risks.length) return "";
  return `<div class="leader-structured-evidence">
    ${evidence.length ? `<h5>专项证据</h5>${list(evidence)}` : ""}
    ${missing.length ? `<h5>专项缺口</h5>${list(missing)}` : ""}
    ${risks.length ? `<h5>专项风险</h5>${list(risks)}` : ""}
  </div>`;
}

function renderSpecializedCheckDetails(key, validation = {}) {
  if (key === "newProductMarket") {
    const catalyst = validation.keyCatalyst || {};
    if (!hasText(catalyst.name) && !safeItems(catalyst.evidence).length) return "";
    return `<section class="leader-structured-detail">
      <h4>未来2—3年最重要催化剂</h4>
      ${detailRows([
        ["名称", catalyst.name],
        ["类型", catalyst.type],
        ["当前阶段", catalyst.stage],
        ["重要原因", catalyst.whyMostImportant],
        ["商业化窗口", catalyst.commercializationWindow],
        ["收入路径", catalyst.revenuePath]
      ])}
      ${structuredEvidence(catalyst)}
    </section>`;
  }
  if (key === "marketCeiling") {
    const ceiling = validation.marketCeilingAnalysis || {};
    if (!hasText(ceiling.coreProduct) && !safeItems(ceiling.evidence).length) return "";
    return `<section class="leader-structured-detail">
      <h4>主营与赛道空间</h4>
      ${detailRows([
        ["核心产品", ceiling.coreProduct],
        ["市场口径", ceiling.marketDefinition],
        ["靠什么赚钱", ceiling.companyMonetization],
        ["TAM", ceiling.tam],
        ["SAM", ceiling.sam],
        ["当前渗透率", ceiling.currentPenetration],
        ["公司份额", ceiling.companyShare],
        ["测算公式", ceiling.ceilingFormula],
        ["保守情景", ceiling.downsideCase],
        ["基准情景", ceiling.baseCase],
        ["乐观情景", ceiling.upsideCase]
      ])}
      ${structuredEvidence(ceiling)}
    </section>`;
  }
  if (key === "supplyDemandBottleneck") {
    const supply = validation.supplyExpansion || {};
    if (!hasText(supply.bottleneckProduct) && !safeItems(supply.evidence).length) return "";
    return `<section class="leader-structured-detail">
      <h4>瓶颈解除与有效供给周期</h4>
      ${detailRows([
        ["瓶颈产品", supply.bottleneckProduct],
        ["瓶颈类型", supply.bottleneckType],
        ["当前供需", supply.currentSupplyDemand],
        ["扩张方式", supply.expansionMode],
        ["准备/审批", supply.preparationAndApproval],
        ["建设/开发", supply.constructionOrDevelopment],
        ["认证/爬坡", supply.qualificationAndRamp],
        ["公司确认周期", supply.companyConfirmedCycle],
        ["行业参考周期", supply.industryReferenceCycle],
        ["总周期", supply.totalCycle],
        ["周期置信度", supply.cycleConfidence],
        ["有效供给时间", supply.effectiveSupplyWindow],
        ["紧缺窗口", supply.shortageWindow]
      ])}
      ${structuredEvidence(supply)}
    </section>`;
  }
  return "";
}

function renderSpecializedPreview(key, validation = {}) {
  const rows = key === "newProductMarket"
    ? [["重点", validation.keyCatalyst?.name], ["阶段", validation.keyCatalyst?.stage], ["窗口", validation.keyCatalyst?.commercializationWindow]]
    : key === "marketCeiling"
      ? [["产品", validation.marketCeilingAnalysis?.coreProduct], ["赚钱方式", validation.marketCeilingAnalysis?.companyMonetization], ["SAM", validation.marketCeilingAnalysis?.sam]]
      : key === "supplyDemandBottleneck"
        ? [["瓶颈", validation.supplyExpansion?.bottleneckProduct], ["公司确认", validation.supplyExpansion?.companyConfirmedCycle], ["行业参考", validation.supplyExpansion?.industryReferenceCycle], ["综合周期", validation.supplyExpansion?.totalCycle], ["有效供给", validation.supplyExpansion?.effectiveSupplyWindow]]
        : [];
  const values = rows.filter(([, value]) => hasText(value));
  if (!values.length) return "";
  return `<div class="leader-structured-preview">${values.map(([label, value]) => `<p><strong>${escapeHtml(label)}</strong>${escapeHtml(value)}</p>`).join("")}</div>`;
}

function renderBusinessProfile(validation = {}) {
  const profile = validation.businessProfile || {};
  const products = Array.isArray(profile.primaryProducts) ? profile.primaryProducts.filter(Boolean) : [];
  if (!hasText(profile.primaryIndustry) && !products.length) return "";
  return `<section class="leader-business-profile">
    <div class="leader-business-head">
      <div>
        <span>行业与商业模式识别</span>
        <h3>${escapeHtml([profile.primaryIndustry, profile.subIndustry].filter(Boolean).join(" · ") || "待识别")}</h3>
      </div>
      <em>${escapeHtml(profile.classificationConfidence || "置信度待核")}</em>
    </div>
    ${safeItems(profile.businessModels).length ? `<div class="leader-business-tags">${safeItems(profile.businessModels).map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""}
    ${products.length ? `<div class="leader-product-grid">${products.slice(0, 5).map((product) => `<article>
      <h4>${escapeHtml(product.name || "未命名产品")}</h4>
      ${product.role ? `<p>${escapeHtml(product.role)}</p>` : ""}
      ${detailRows([
        ["收入贡献", product.revenueContribution],
        ["赚钱方式", product.monetization],
        ["客户", product.customers]
      ])}
      ${safeItems(product.evidence).length ? `<details><summary>产品证据</summary>${list(product.evidence)}</details>` : ""}
    </article>`).join("")}</div>` : ""}
    ${detailRows([["利润公式", profile.profitFormula]])}
    ${safeItems(profile.profitDrivers).length ? `<div class="leader-profit-drivers"><strong>主要利润驱动</strong>${list(profile.profitDrivers)}</div>` : ""}
    ${safeItems(profile.missingEvidence).length ? `<details class="leader-business-missing"><summary>商业模式仍缺证据</summary>${list(profile.missingEvidence)}</details>` : ""}
  </section>`;
}

function renderCheck(item = {}, validation = {}) {
  const cls = statusClass(item.status, item.score);
  const evidenceCount = safeItems(item.evidence).length;
  const missingCount = safeItems(item.missingEvidence).length;
  const riskCount = safeItems(item.risks).length;
  return `<article class="leader-check-card ${cls}">
    <div class="leader-check-head">
      <div>
        <span class="leader-status-pill">${escapeHtml(item.status || "待验证")}</span>
        <h3>${escapeHtml(item.label || item.key || "验证项")}</h3>
      </div>
      <strong class="leader-check-score">${Number.isFinite(Number(item.score)) ? Math.round(Number(item.score)) : "--"}</strong>
    </div>
    <p class="leader-check-summary">${escapeHtml(item.summary || "")}</p>
    ${renderSpecializedPreview(item.key, validation)}
    <div class="leader-check-meta">
      <span>证据 ${evidenceCount}</span>
      <span class="${missingCount ? "watch" : "good"}">缺口 ${missingCount}</span>
      ${riskCount ? `<span class="bad">风险 ${riskCount}</span>` : ""}
    </div>
    <details class="leader-check-collapse">
      <summary>证据与缺口</summary>
      <div class="leader-check-detail">
        ${renderSpecializedCheckDetails(item.key, validation)}
        <h4>已有证据</h4>
        ${list(item.evidence, "暂无直接证据。")}
        <h4>自动补证后仍缺/待验证</h4>
        ${list(item.missingEvidence, "暂无明显缺口。")}
        ${
          Array.isArray(item.risks) && item.risks.length
            ? `<h4>风险</h4>${list(item.risks)}`
            : ""
        }
      </div>
    </details>
  </article>`;
}

export function renderFinancialLeaderValidation(payload = {}) {
  const panel = $("#financial-leader-validation");
  if (!panel) return;
  const validation = payload.leaderValidation;
  if (!validation) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  const checks = Array.isArray(validation.checks) ? validation.checks : [];
  const redFlags = safeItems(validation.redFlags).length ? safeItems(validation.redFlags) : safeItems(validation.killSwitches);
  const followUps = safeItems(validation.watchItems).length ? validation.watchItems : validation.missingEvidence;
  const sourceLabel = validation.sourceLabel || validation.sourceMode || "";
  panel.innerHTML = `<div class="leader-validation-header">
    <div>
      <span>${escapeHtml(validation.framework || "七项验证")}</span>
      <h2>${escapeHtml(validation.level || "待验证")}</h2>
      <p>${escapeHtml(validation.summary || "")}</p>
      ${sourceLabel ? `<small>${escapeHtml(sourceLabel)}</small>` : ""}
    </div>
    <strong class="leader-total-score ${scoreClass(validation.score)}">${Number.isFinite(Number(validation.score)) ? Math.round(Number(validation.score)) : "--"}</strong>
  </div>
  ${renderBusinessProfile(validation)}
  <div class="leader-check-grid">
    ${checks.map((item) => renderCheck(item, validation)).join("")}
  </div>
  <div class="leader-validation-bottom">
    <div class="leader-bottom-card ${redFlags.length ? "bad" : ""}">
      <h3>排雷红线</h3>
      ${list(redFlags, "暂未触发硬性排雷项。")}
    </div>
    <div class="leader-bottom-card">
      <h3>下一步补证</h3>
      ${list(followUps, "暂无补证项。")}
    </div>
  </div>
  ${validation.methodology ? `<p class="leader-methodology">${escapeHtml(validation.methodology)}</p>` : ""}`;
}
