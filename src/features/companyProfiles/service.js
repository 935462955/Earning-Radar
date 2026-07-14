const { PROFILE_TTL } = require("../../config/serviceSettings");
const { cachedEastmoneyJson, eastmoneySecuritiesUrl } = require("../../clients/eastmoney");
const { cachedNasdaqJson } = require("../../clients/nasdaq");
const { cachedSecJson } = require("../../clients/sec");
const { mapLimit } = require("../../core/async");
const { cikPad, normalizeTicker } = require("../../core/symbols");
const { conciseText, normalizedDescription } = require("../../core/text");
const {
  ashareMarketCapDisplay,
  ashareSecucodeFromCode,
  fetchAshareQuotes
} = require("../ashare/market");
const { translateToChinese } = require("../translation/service");
const { loadTickerMap } = require("../universe");
const { hkCode, hkMarketCapDisplay, fetchHkQuotes } = require("../hk/market");

function fieldValue(data, key) {
  const value = data?.[key];
  if (value && typeof value === "object" && "value" in value) return value.value || "";
  return value || "";
}

function productSummaryFromDescription(text) {
  const normalized = normalizedDescription(text, 2600);
  if (!normalized) return "";
  const match = normalized.match(
    /(?:主要产品包括|主要产品为|产品主要包括|产品包括|产品覆盖|服务包括|主要服务包括|主要应用于|产品主要应用于)[^。；;]{8,420}[。；;]?/
  );
  return match ? normalizedDescription(match[0], 520) : "";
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
    mainBusiness: businessDescription,
    companyIntro: businessDescription,
    productSummary: productSummaryFromDescription(businessDescription),
    businessDescription,
    profileSource: businessDescription ? "Nasdaq company profile" : "",
    profileVersion: 2,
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
    mainBusiness: sicDescription ? `SEC 行业分类：${sicDescription}` : "",
    companyIntro: "",
    productSummary: "",
    businessDescription: sicDescription ? `SEC 行业分类：${sicDescription}` : "",
    profileSource: sicDescription ? "SEC submissions" : "",
    profileVersion: 2,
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

async function fetchAshareCompanyProfile(symbol, force = false) {
  const code = normalizeTicker(symbol).slice(0, 6);
  const secucode = ashareSecucodeFromCode(code);
  const params = new URLSearchParams({
    pageNumber: "1",
    pageSize: "1",
    source: "HSF10",
    client: "PC",
    reportName: "RPT_F10_ORG_BASICINFO",
    columns: "ALL",
    filter: `(SECUCODE="${secucode}")`
  });
  const url = `https://datacenter.eastmoney.com/securities/api/data/v1/get?${params.toString()}`;
  const payload = await cachedEastmoneyJson(url, force, PROFILE_TTL);
  const data = payload?.result?.data?.[0] || {};
  const quoteMap = await fetchAshareQuotes([secucode], force);
  const quote = quoteMap.get(code) || {};
  const mainBusiness = normalizedDescription(data.MAIN_BUSINESS || "", 700);
  const companyIntro = normalizedDescription(data.ORG_PROFIE || "", 2600);
  const productSummary =
    productSummaryFromDescription(companyIntro) ||
    productSummaryFromDescription(mainBusiness) ||
    normalizedDescription(mainBusiness, 520);
  return {
    symbol: code,
    name: data.SECURITY_NAME_ABBR || quote.name || code,
    chineseName: data.ORG_NAME || "",
    sector: data.EM2016 || "",
    industry: quote.industry || data.MAIN_BUSINESS || "",
    region: data.REGIONBK || "",
    marketCap: ashareMarketCapDisplay(quote.marketCap),
    mainBusiness,
    companyIntro,
    productSummary,
    businessDescription: normalizedDescription(
      [mainBusiness ? `主营业务：${mainBusiness}` : "", companyIntro]
        .filter(Boolean)
        .join(" "),
      3200
    ),
    profileSource: "东方财富 F10 公司资料",
    profileVersion: 2,
    status: data.SECURITY_CODE ? "ok" : "empty"
  };
}

async function getAshareCompanyProfiles(symbols, force = false) {
  const normalizedSymbols = [
    ...new Set(
      String(symbols || "")
        .split(/[,，\s]+/)
        .map((symbol) => symbol.trim().slice(0, 6))
        .filter(Boolean)
    )
  ].slice(0, 120);
  if (!normalizedSymbols.length) {
    return {
      generatedAt: new Date().toISOString(),
      source: "东方财富 F10 公司资料",
      requested: 0,
      profiles: {}
    };
  }
  const rows = await mapLimit(normalizedSymbols, 5, (symbol) => fetchAshareCompanyProfile(symbol, force));
  const profiles = {};
  for (const row of rows) {
    if (row?.error) {
      profiles[row.item || ""] = { symbol: row.item || "", status: "error", businessDescription: "", error: row.error };
    } else if (row?.symbol) {
      profiles[row.symbol] = row;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    source: "东方财富 F10 公司资料",
    requested: normalizedSymbols.length,
    profiles
  };
}

async function fetchHkCompanyProfile(symbol, force = false, quoteMap = null) {
  const code = hkCode(symbol);
  const url = eastmoneySecuritiesUrl("RPT_HKF10_INFO_ORGPROFILE", {
    columns: "SECUCODE,SECURITY_CODE,ORG_NAME,ORG_EN_ABBR,BELONG_INDUSTRY,ORG_PROFILE,REG_PLACE",
    pageSize: "1",
    filter: `(SECUCODE="${code}.HK")`
  });
  const payload = await cachedEastmoneyJson(url, force, PROFILE_TTL);
  const data = payload?.result?.data?.[0] || {};
  const quote = quoteMap?.get(code) || {};
  const companyIntro = normalizedDescription(data.ORG_PROFILE || "", 2800);
  return {
    symbol: code,
    name: quote.name || data.ORG_NAME || code,
    chineseName: data.ORG_NAME || "",
    sector: "",
    industry: data.BELONG_INDUSTRY || "",
    region: data.REG_PLACE || "",
    marketCap: hkMarketCapDisplay(quote.marketCap),
    mainBusiness: companyIntro,
    companyIntro,
    productSummary: productSummaryFromDescription(companyIntro),
    businessDescription: companyIntro,
    profileSource: "东方财富港股 F10 公司资料",
    profileVersion: 2,
    status: data.SECURITY_CODE ? "ok" : "empty"
  };
}

async function getHkCompanyProfiles(symbols, force = false) {
  const normalizedSymbols = [...new Set(String(symbols || "").split(/[,，\s]+/).map(hkCode).filter(Boolean))].slice(0, 120);
  const quotes = await fetchHkQuotes(force);
  const quoteMap = new Map(quotes.map((item) => [item.symbol, item]));
  const rows = await mapLimit(normalizedSymbols, 5, (symbol) => fetchHkCompanyProfile(symbol, force, quoteMap));
  const profiles = {};
  for (const row of rows) {
    if (row?.error) profiles[row.item || ""] = { symbol: row.item || "", status: "error", businessDescription: "" };
    else if (row?.symbol) profiles[row.symbol] = row;
  }
  return {
    generatedAt: new Date().toISOString(),
    source: "东方财富港股 F10 公司资料",
    requested: normalizedSymbols.length,
    profiles
  };
}

module.exports = {
  fetchNasdaqCompanyProfile,
  fetchSecCompanyProfile,
  getUsCompanyProfiles,
  fetchAshareCompanyProfile,
  getAshareCompanyProfiles,
  fetchHkCompanyProfile,
  getHkCompanyProfiles
};
