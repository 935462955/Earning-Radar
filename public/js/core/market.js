export function currentMarket() {
  return document.body.dataset.market || "us";
}

export function isAshareMarket() {
  return currentMarket() === "cn";
}

export function isHkMarket() {
  return currentMarket() === "hk";
}

export function rankingEndpoint() {
  return isAshareMarket() ? "/api/ashare-rankings" : isHkMarket() ? "/api/hk-rankings" : "/api/rankings";
}

export function rankingStreamEndpoint() {
  return isAshareMarket() ? "/api/ashare-rankings/stream" : isHkMarket() ? "/api/hk-rankings/stream" : "/api/rankings/stream";
}

export function calendarEndpoint() {
  return isAshareMarket() ? "/api/ashare-calendar" : isHkMarket() ? "/api/hk-calendar" : "/api/calendar";
}

export function companyProfilesEndpoint() {
  return isAshareMarket() ? "/api/ashare-company-profiles" : isHkMarket() ? "/api/hk-company-profiles" : "/api/company-profiles";
}

export function financialsUrl(symbol, market = currentMarket(), name = "") {
  const params = new URLSearchParams({
    market,
    symbol: symbol || ""
  });
  if (name) params.set("name", name);
  return `/financials.html?${params.toString()}`;
}
