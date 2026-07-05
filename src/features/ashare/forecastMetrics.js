const { finiteOrNull, firstFiniteOrNull } = require("../../core/number");
const { ashareMoney } = require("./format");

function averageFinite(values = []) {
  const numbers = values.map(finiteOrNull).filter((value) => value != null);
  if (!numbers.length) return null;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

function ashareForecastNetIncome(row) {
  return firstFiniteOrNull(
    row?.FORECAST_JZ,
    averageFinite([row?.PREDICT_AMT_LOWER, row?.PREDICT_AMT_UPPER])
  );
}

function ashareForecastProfitGrowth(row) {
  return firstFiniteOrNull(
    row?.INCREASE_JZ,
    averageFinite([row?.ADD_AMP_LOWER, row?.ADD_AMP_UPPER])
  );
}

function ashareForecastRangeDisplay(row) {
  const lower = finiteOrNull(row?.PREDICT_AMT_LOWER);
  const upper = finiteOrNull(row?.PREDICT_AMT_UPPER);
  if (lower != null && upper != null && lower !== upper) {
    return `${ashareMoney(lower)} 至 ${ashareMoney(upper)}`;
  }
  const value = ashareForecastNetIncome(row);
  return value == null ? "" : ashareMoney(value);
}

function ashareForecastGrowthDisplay(row) {
  const lower = finiteOrNull(row?.ADD_AMP_LOWER);
  const upper = finiteOrNull(row?.ADD_AMP_UPPER);
  if (lower != null && upper != null && lower !== upper) {
    return `${lower.toFixed(1)}% 至 ${upper.toFixed(1)}%`;
  }
  const value = ashareForecastProfitGrowth(row);
  return value == null ? "" : `${value.toFixed(1)}%`;
}

function ashareForecastText(row) {
  return [
    row?.PREDICT_TYPE,
    row?.PREDICT_CONTENT,
    row?.CHANGE_REASON_EXPLAIN,
    row?.PREDICT_FINANCE
  ]
    .filter(Boolean)
    .join("\n");
}

module.exports = {
  averageFinite,
  ashareForecastNetIncome,
  ashareForecastProfitGrowth,
  ashareForecastRangeDisplay,
  ashareForecastGrowthDisplay,
  ashareForecastText
};
