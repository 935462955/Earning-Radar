const { getFinancials } = require("./service");
const { getFinancialLlmAnalysis } = require("./analysisService");

module.exports = {
  getFinancials,
  getFinancialAnalysis: getFinancialLlmAnalysis
};
