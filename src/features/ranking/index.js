const { parseRankingOptions } = require("./options");
const { getRankings } = require("./usService");
const { getAshareRankings } = require("./ashareService");
const { getHkRankings } = require("./hkService");

module.exports = {
  parseRankingOptions,
  getUsRankings: getRankings,
  getAshareRankings,
  getHkRankings
};
