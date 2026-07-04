function normalizeTicker(ticker) {
  return String(ticker || "").trim().toUpperCase().replace(/\./g, "-");
}

function cikPad(cik) {
  return String(cik).padStart(10, "0");
}

function cikPlain(cik) {
  return String(Number(cik));
}

module.exports = {
  normalizeTicker,
  cikPad,
  cikPlain
};
