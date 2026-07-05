const { getFinancials } = require("./service");
const { getFinancialLlmAnalysis } = require("../../legacy/services");

module.exports = {
  getFinancials,
  getFinancialAnalysis: getFinancialLlmAnalysis
};
