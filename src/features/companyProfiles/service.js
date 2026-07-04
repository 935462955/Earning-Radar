const { PROFILE_TTL } = require("../../config/serviceSettings");
const { cachedNasdaqJson } = require("../../clients/nasdaq");
const { cachedSecJson } = require("../../clients/sec");
const { mapLimit } = require("../../core/async");
const { cikPad, normalizeTicker } = require("../../core/symbols");
const { conciseText, normalizedDescription } = require("../../core/text");
const { translateToChinese } = require("../translation/service");
const { loadTickerMap } = require("../universe");

function fieldValue(data, key) {
  const value = data?.[key];
  if (value && typeof value === "object" && "value" in value) return value.value || "";
  return value || "";
}

async function fetchNasdaqCompanyProfile(symbol, force = false) {
  const url = `https://api.nasdaq.com/api/company/${encodeURIComponent(
    symbol
  )}/company-profile`;
  const payload = await cachedNasdaqJson(url, force, PROFILE_TTL);
  const data = payload?.data || {};
  const businessDescription = normalizedDescription(fieldValue(data, "CompanyDescription"));
  return {
    symbol,
    name: fieldValue(data, "CompanyName"),
    sector: fieldValue(data, "Sector"),
    industry: fieldValue(data, "Industry"),
    region: fieldValue(data, "Region"),
    businessDescription,
    profileSource: businessDescription ? "Nasdaq company profile" : "",
    status: businessDescription ? "ok" : "empty"
  };
}

async function fetchSecCompanyProfile(symbol, company, force = false) {
  if (!company?.cik) {
    return {
      symbol,
      businessDescription: "",
      profileSource: "",
      status: "missing-cik"
    };
  }
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${cikPad(company.cik)}.json`;
  const submissions = await cachedSecJson(submissionsUrl, force, PROFILE_TTL);
  const sicDescription = conciseText(submissions.sicDescription || "");
  return {
    symbol,
    name: submissions.name || company.name || symbol,
    sector: "",
    industry: sicDescription,
    region: "",
    businessDescription: sicDescription ? `SEC 行业分类：${sicDescription}` : "",
    profileSource: sicDescription ? "SEC submissions" : "",
    status: sicDescription ? "ok" : "empty"
  };
}

async function getUsCompanyProfiles(symbols, force = false) {
  const normalizedSymbols = [
    ...new Set(
      String(symbols || "")
        .split(/[,，\s]+/)
        .map((symbol) => normalizeTicker(symbol.trim()))
        .filter(Boolean)
    )
  ].slice(0, 120);
  if (!normalizedSymbols.length) {
    return {
      generatedAt: new Date().toISOString(),
      source: "Nasdaq company profile; SEC submissions fallback",
      requested: 0,
      profiles: {}
    };
  }
  const tickerMap = await loadTickerMap(force);
  const rows = await mapLimit(normalizedSymbols, 5, async (symbol) => {
    const company = tickerMap.get(symbol);
    let profile;
    try {
      profile = await fetchNasdaqCompanyProfile(symbol, force);
    } catch {
      // Fall back to SEC below.
    }
    if (!profile?.businessDescription && !profile?.industry && !profile?.sector) {
      try {
        profile = await fetchSecCompanyProfile(symbol, company, force);
      } catch (error) {
        return {
          symbol,
          businessDescription: "",
          profileSource: "",
          status: "error",
          error: error.message
        };
      }
    }

    const sourceName = profile.name || company?.name || symbol;
    try {
      const translation = await translateToChinese(sourceName, force);
      if (translation.status === "ok") {
        profile.chineseName = translation.translatedText;
        profile.nameTranslationSource = translation.provider;
      }
    } catch {
      profile.chineseName = "";
      profile.nameTranslationSource = "";
    }
    return profile;
  });
  const profiles = {};
  for (const row of rows) {
    if (row?.error) {
      const symbol = row.item || "";
      if (!symbol) continue;
      profiles[symbol] = {
        symbol,
        businessDescription: "",
        profileSource: "",
        status: "error",
        error: row.error
      };
      continue;
    }
    if (!row?.symbol) continue;
    profiles[row.symbol] = row;
  }
  return {
    generatedAt: new Date().toISOString(),
    source: "Nasdaq company profile; SEC submissions fallback",
    requested: normalizedSymbols.length,
    profiles
  };
}

module.exports = {
  fetchNasdaqCompanyProfile,
  fetchSecCompanyProfile,
  getUsCompanyProfiles
};
