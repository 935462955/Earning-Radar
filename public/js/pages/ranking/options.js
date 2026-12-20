import { $ } from "../../core/dom.js";
import { currentMarket } from "../../core/market.js";
import { state } from "../../core/state.js";

function readAnalysisOptions() {
  return {
    limit: Math.min(500, Math.max(1, Number($("#analysis-limit")?.value || 100))),
    reuse: $("#reuse-analysis")?.checked !== false,
    cashFlow: $("#include-cash-flow")?.checked === true,
    cashFlowThreshold: Math.min(500, Math.max(0, Number($("#cash-flow-threshold")?.value || 25))),
    focusCompanies: $("#focus-companies")?.value?.trim() || "",
    keywords: $("#custom-keywords")?.value?.trim() || ""
  };
}

function analysisOptionsStorageKey() {
  return `earningsRadar.analysisOptions.${currentMarket()}`;
}

export function persistAnalysisOptions() {
  const options = readAnalysisOptions();
  localStorage.setItem(analysisOptionsStorageKey(), JSON.stringify(options));
}

export function restoreAnalysisOptions() {
  try {
    const options = JSON.parse(
      localStorage.getItem(analysisOptionsStorageKey()) ||
        localStorage.getItem("earningsRadar.analysisOptions") ||
        "{}"
    );
    if (options.limit && $("#analysis-limit")) $("#analysis-limit").value = options.limit;
    if (typeof options.reuse === "boolean" && $("#reuse-analysis")) {
      $("#reuse-analysis").checked = options.reuse;
    }
    if (typeof options.cashFlow === "boolean" && $("#include-cash-flow")) {
      $("#include-cash-flow").checked = options.cashFlow;
    }
    if (options.cashFlowThreshold != null && $("#cash-flow-threshold")) {
      $("#cash-flow-threshold").value = options.cashFlowThreshold;
    }
    if (options.focusCompanies != null && $("#focus-companies")) {
      $("#focus-companies").value = options.focusCompanies;
    }
    if (options.keywords != null && $("#custom-keywords")) {
      $("#custom-keywords").value = options.keywords;
    }
  } catch {
    localStorage.removeItem(analysisOptionsStorageKey());
  }
}

export function rankingQuery(force = false) {
  const options = readAnalysisOptions();
  const params = new URLSearchParams();
  if (force) params.set("force", "1");
  params.set("limit", String(options.limit));
  params.set("sort", state.rankingSort.key);
  params.set("direction", state.rankingSort.direction);
  params.set("reuse", options.reuse ? "1" : "0");
  if (options.cashFlow) {
    params.set("cashFlow", "1");
    params.set("cashFlowThreshold", String(options.cashFlowThreshold));
  }
  if (options.focusCompanies) params.set("focus", options.focusCompanies);
  if (options.keywords) params.set("keywords", options.keywords);
  return params.toString();
}
