const { PORT, SEC_USER_AGENT } = require("../config/runtime");
const { parseRankingOptions } = require("../features/ranking/options");
const { getRankings } = require("../features/ranking/usService");
const { getAshareRankings } = require("../features/ranking/ashareService");
const {
  getUsCompanyProfiles: getCompanyProfiles,
  getAshareCompanyProfiles
} = require("../features/companyProfiles/service");
const { getFinancials } = require("../features/financials/service");
const { loadUniverse } = require("../features/universe");

module.exports = {
  PORT,
  SEC_USER_AGENT,
  parseRankingOptions,
  getRankings,
  getAshareRankings,
  getCompanyProfiles,
  getAshareCompanyProfiles,
  getFinancials,
  loadUniverse
};
