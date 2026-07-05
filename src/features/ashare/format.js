const { formatNumber } = require("../../core/format");

function ashareMoney(value) {
  if (!Number.isFinite(Number(value))) return "";
  return formatNumber(Number(value));
}

module.exports = {
  ashareMoney
};
