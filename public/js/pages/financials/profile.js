import { fetchJson } from "../../core/api.js";
import { $, escapeHtml } from "../../core/dom.js";
import { state } from "../../core/state.js";
import {
  businessExpansionKey,
  collapsedBusinessText,
  formatMarketCap,
  hasChineseText,
  translationKey
} from "../calendar/helpers.js";

function profileEndpoint(market) {
  return market === "cn" ? "/api/ashare-company-profiles" : "/api/company-profiles";
}

function profileForPayload(payload) {
  const symbol = String(payload?.symbol || "").trim();
  return state.companyProfiles[symbol] || state.companyProfiles[symbol.toUpperCase()] || {};
}

function profileKey(payload) {
  return String(payload?.symbol || "").trim();
}

function normalizedText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function productsFromDescription(text) {
  const normalized = normalizedText(text);
  if (!normalized) return "";
  const chineseMatch = normalized.match(
    /(?:主要产品包括|主要产品为|产品主要包括|产品包括|产品覆盖|服务包括|主要服务包括|主要应用于|产品主要应用于)[^。；;]{8,420}[。；;]?/
  );
  if (chineseMatch) return normalizedText(chineseMatch[0]);
  const englishSentence = normalized
    .split(/(?<=[.!?])\s+/)
    .find((sentence) =>
      /(?:products?|solutions?|services?|offers?|provides?|manufactures?|designs?|develops?|sells?)/i.test(sentence)
    );
  return normalizedText(englishSentence || "").slice(0, 520);
}

function displayMarketCap(profile, payload) {
  const latestValue = payload.latestMarketCap?.value ?? payload.latestMarketCap?.marketCap;
  if (!profile.marketCap && !latestValue) return "";
  if (profile.marketCap) {
    return formatMarketCap(profile.marketCap, payload.market === "cn" ? "¥" : "$");
  }
  const value = Number(latestValue);
  return Number.isFinite(value)
    ? `${payload.market === "cn" ? "¥" : "$"}${(value / payload.unitDivisor).toFixed(1)}${payload.unitLabel}`
    : "";
}

function profileLine(label, value) {
  return `<div>
    <span>${escapeHtml(label)}</span>
    <strong>${escapeHtml(value || "--")}</strong>
  </div>`;
}

function profileTextBlock(title, text, options = {}) {
  const cleanText = normalizedText(text);
  if (!cleanText) return "";
  return `<div class="financial-profile-block${options.isMuted ? " is-muted" : ""}">
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(cleanText)}</p>
  </div>`;
}

async function translateFinancialProfile(payload) {
  const profile = profileForPayload(payload);
  const sourceText = profile.businessDescription || "";
  const symbol = profileKey(payload);
  if (!sourceText || !symbol) return;
  const key = translationKey(symbol, sourceText);
  if (state.translationRequests.has(key)) return;
  state.translationRequests.add(key);
  state.businessTranslations[key] = { status: "loading", text: "" };
  renderFinancialCompanyProfile(payload);
  try {
    const translation = await fetchJson(`/api/translate?text=${encodeURIComponent(sourceText)}`);
    state.businessTranslations[key] = {
      status: translation.status === "ok" || translation.status === "already-chinese" ? "ok" : "unchanged",
      text: translation.translatedText || sourceText
    };
  } catch (error) {
    state.translationRequests.delete(key);
    state.businessTranslations[key] = {
      status: "error",
      text: `翻译失败：${error.message}`
    };
  }
  renderFinancialCompanyProfile(payload);
}

export function renderFinancialCompanyProfile(payload) {
  const panel = $("#financial-company-profile");
  if (!panel || !payload?.symbol) return;
  panel.hidden = false;
  const symbol = profileKey(payload);
  const profile = profileForPayload(payload);
  const name = profile.name || payload.name || symbol;
  const fullName = profile.chineseName && profile.chineseName !== name ? profile.chineseName : "";
  const industry = [profile.sector, profile.industry].filter(Boolean).join(" / ");
  const marketCap = displayMarketCap(profile, payload);
  const regionAndCap = [profile.region, marketCap ? `市值 ${marketCap}` : ""]
    .filter(Boolean)
    .join(" / ");
  const source = profile.profileSource || (profile.status === "loading" ? "正在读取公司资料" : "公司资料接口");
  const mainBusiness = profile.mainBusiness || "";
  const profileIntro = profile.companyIntro || profile.businessDescription || "";
  const productSummary = profile.productSummary || productsFromDescription(profileIntro);
  const sourceDescription =
    profile.businessDescription ||
    (profile.status === "loading"
      ? "正在读取公司行业、简介和产品资料..."
      : profile.status
        ? "暂未获取到公开简介。"
        : "正在读取公司行业、简介和产品资料...");
  const translation = profile.businessDescription
    ? state.businessTranslations[translationKey(symbol, profile.businessDescription)]
    : null;
  const translatedDescription = translation?.text || sourceDescription;
  const expansionKey = businessExpansionKey(symbol, translatedDescription);
  const isExpanded = state.expandedBusinessDescriptions.has(expansionKey);
  const description = collapsedBusinessText(translatedDescription, isExpanded, 320);
  const canExpand = normalizedText(translatedDescription).length > 320;
  const canTranslate =
    Boolean(profile.businessDescription) &&
    !hasChineseText(profile.businessDescription) &&
    (!translation || translation.status === "error");
  const translateLabel =
    {
      loading: "翻译中",
      error: "重试翻译",
      unchanged: "无中文结果",
      ok: "已翻译"
    }[translation?.status] || "翻译";

  panel.innerHTML = `<div class="financial-company-heading">
      <div>
        <span>公司资料</span>
        <h2>${escapeHtml(name)}</h2>
        ${fullName ? `<p>${escapeHtml(fullName)}</p>` : ""}
      </div>
      <small>${escapeHtml(source)}</small>
    </div>
    <div class="financial-company-meta">
      ${profileLine("行业", industry)}
      ${profileLine("地区/市值", regionAndCap)}
      ${profileLine("资料状态", profile.status === "error" ? "读取失败" : profile.status === "empty" ? "暂无简介" : "已获取")}
    </div>
    <div class="financial-profile-content">
      ${profileTextBlock("主营业务", mainBusiness || "资料接口未单独返回主营业务，将使用公司简介补充。", {
        isMuted: !mainBusiness
      })}
      ${profileTextBlock("产品/服务", productSummary || "资料接口未抽取到明确产品字段，请参考公司简介。", {
        isMuted: !productSummary
      })}
      <div class="financial-profile-block">
        <h3>公司简介</h3>
        <p>${escapeHtml(description)}</p>
        <div class="event-business-actions">
          ${
            canExpand
              ? `<button class="text-action-button" type="button" data-financial-expand-key="${escapeHtml(
                  expansionKey
                )}">${isExpanded ? "收起" : "展开"}</button>`
              : ""
          }
          ${
            profile.businessDescription
              ? `<button class="text-action-button" type="button" data-financial-translate="${escapeHtml(
                  symbol
                )}" ${canTranslate ? "" : "disabled"}>${escapeHtml(translateLabel)}</button>`
              : ""
          }
        </div>
      </div>
    </div>`;

  panel.querySelector("[data-financial-expand-key]")?.addEventListener("click", (event) => {
    const key = event.currentTarget.dataset.financialExpandKey;
    if (!key) return;
    if (state.expandedBusinessDescriptions.has(key)) {
      state.expandedBusinessDescriptions.delete(key);
    } else {
      state.expandedBusinessDescriptions.add(key);
    }
    renderFinancialCompanyProfile(payload);
  });
  panel.querySelector("[data-financial-translate]")?.addEventListener("click", () => {
    void translateFinancialProfile(payload);
  });
}

export async function ensureFinancialCompanyProfile(payload, force = false) {
  const symbol = profileKey(payload);
  if (!symbol) return;
  const existing = profileForPayload(payload);
  const needsFetch = force || !existing.status || existing.status === "loading" || existing.profileVersion !== 2;
  if (!needsFetch) {
    renderFinancialCompanyProfile(payload);
    return;
  }
  const requestKey = `financial-profile:${payload.market}:${symbol}:${force ? "force" : "cache"}`;
  if (state.profileRequests.has(requestKey)) return;
  state.profileRequests.add(requestKey);
  if (!existing.status) {
    state.companyProfiles[symbol] = { symbol, status: "loading" };
    renderFinancialCompanyProfile(payload);
  }
  try {
    const response = await fetchJson(
      `${profileEndpoint(payload.market)}?symbols=${encodeURIComponent(symbol)}${force ? "&force=1" : ""}`
    );
    const profiles = response.profiles || {};
    state.companyProfiles[symbol] = profiles[symbol] || profiles[symbol.toUpperCase()] || {
      symbol,
      status: "empty",
      businessDescription: ""
    };
  } catch (error) {
    state.companyProfiles[symbol] = {
      ...existing,
      symbol,
      status: "error",
      businessDescription: existing.businessDescription || "",
      error: error.message
    };
  }
  if (state.financialPayload?.symbol === symbol) renderFinancialCompanyProfile(state.financialPayload);
}
