const {
  getFinancials,
  getFinancialLlmAnalysis
} = require("../../legacy/services");

module.exports = {
  getFinancials,
  getFinancialAnalysis: getFinancialLlmAnalysis
};
