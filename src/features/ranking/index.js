const { parseRankingOptions } = require("./options");
const { getRankings } = require("./usService");
const { getAshareRankings } = require("./ashareService");

module.exports = {
  parseRankingOptions,
  getUsRankings: getRankings,
  getAshareRankings
};
