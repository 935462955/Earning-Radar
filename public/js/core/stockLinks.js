import { escapeHtml } from "./dom.js";
import { currentMarket } from "./market.js";

function usStockSymbol(symbol) {
  return String(symbol || "")
    .toUpperCase()
    .replace(/[^A-Z0-9.-]/g, "");
}

function domesticUsStockLinks(symbol) {
  const safeSymbol = encodeURIComponent(usStockSymbol(symbol));
  return [
    { label: "东财", url: `https://quote.eastmoney.com/us/${safeSymbol}.html` },
    { label: "雪球", url: `https://xueqiu.com/S/${safeSymbol}` },
    { label: "新浪", url: `https://stock.finance.sina.com.cn/usstock/quotes/${safeSymbol}.html` }
  ];
}

function ashareStockUrl(symbol) {
  const code = String(symbol || "").replace(/\D/g, "").slice(0, 6);
  if (!code) return "";
  const prefix = code.startsWith("6") ? "sh" : code.startsWith("8") || code.startsWith("4") || code.startsWith("9") ? "bj" : "sz";
  return `https://quote.eastmoney.com/${prefix}${code}.html`;
}

function xueqiuAshareStockUrl(symbol) {
  const code = String(symbol || "").replace(/\D/g, "").slice(0, 6);
  if (!code) return "";
  const prefix = code.startsWith("6") ? "SH" : code.startsWith("8") || code.startsWith("4") || code.startsWith("9") ? "BJ" : "SZ";
  return `https://xueqiu.com/S/${prefix}${code}`;
}

function domesticAshareStockLinks(item) {
  const eastmoneyUrl = item.stockUrl || ashareStockUrl(item.symbol);
  const xueqiuUrl = xueqiuAshareStockUrl(item.symbol);
  return [
    { label: "东财", url: eastmoneyUrl },
    { label: "雪球", url: xueqiuUrl }
  ];
}

function hkStockUrl(symbol) {
  const code = String(symbol || "").replace(/\D/g, "").slice(-5).padStart(5, "0");
  return code ? `https://quote.eastmoney.com/hk/${code}.html` : "";
}

export function primaryStockUrl(item, market = currentMarket()) {
  if (market === "us") return domesticUsStockLinks(item.symbol)[0].url;
  return item.stockUrl || (market === "hk" ? hkStockUrl(item.symbol) : ashareStockUrl(item.symbol)) || "#";
}

export function stockLinksHtml(item, market = currentMarket()) {
  const links = market === "us"
    ? domesticUsStockLinks(item.symbol)
    : market === "hk"
      ? [{ label: "东财", url: item.stockUrl || hkStockUrl(item.symbol) }]
      : item.stockLinks?.length
        ? item.stockLinks
        : domesticAshareStockLinks(item);
  return links
    .filter((link) => link.url)
    .map(
      (link) =>
        `<a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(
          link.label || "股票页"
        )}</a>`
    )
    .join("");
}
