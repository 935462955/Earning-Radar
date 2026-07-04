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

export function primaryStockUrl(item, market = currentMarket()) {
  if (market === "us") return domesticUsStockLinks(item.symbol)[0].url;
  return item.stockUrl || "#";
}

export function stockLinksHtml(item) {
  const links = currentMarket() === "us"
    ? domesticUsStockLinks(item.symbol)
    : item.stockLinks?.length
    ? item.stockLinks
    : item.stockUrl
      ? [{ label: "股票页", url: item.stockUrl }]
      : [];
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
