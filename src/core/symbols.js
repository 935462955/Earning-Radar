function normalizeTicker(ticker) {
  return String(ticker || "").trim().toUpperCase();
}

module.exports = {
  normalizeTicker
};
