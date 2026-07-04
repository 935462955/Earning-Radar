const { cikPlain, normalizeTicker } = require("../../core/symbols");

function usStockSymbol(ticker) {
  return normalizeTicker(String(ticker || "")).replace(/[^A-Z0-9.-]/g, "");
}

function eastmoneyUsStockUrl(ticker) {
  return `https://quote.eastmoney.com/us/${encodeURIComponent(usStockSymbol(ticker))}.html`;
}

function xueqiuUsStockUrl(ticker) {
  return `https://xueqiu.com/S/${encodeURIComponent(usStockSymbol(ticker))}`;
}

function sinaUsStockUrl(ticker) {
  return `https://stock.finance.sina.com.cn/usstock/quotes/${encodeURIComponent(usStockSymbol(ticker))}.html`;
}

function usStockLinks(ticker) {
  return [
    { label: "东财", url: eastmoneyUsStockUrl(ticker) },
    { label: "雪球", url: xueqiuUsStockUrl(ticker) },
    { label: "新浪", url: sinaUsStockUrl(ticker) }
  ];
}

function stockUrl(ticker) {
  return eastmoneyUsStockUrl(ticker);
}

function secFilingUrl(cik, accessionNumber, primaryDocument) {
  if (!cik || !accessionNumber || !primaryDocument) return "";
  const accession = accessionNumber.replaceAll("-", "");
  return `https://www.sec.gov/Archives/edgar/data/${cikPlain(cik)}/${accession}/${primaryDocument}`;
}

module.exports = {
  usStockSymbol,
  eastmoneyUsStockUrl,
  xueqiuUsStockUrl,
  sinaUsStockUrl,
  usStockLinks,
  stockUrl,
  secFilingUrl
};
