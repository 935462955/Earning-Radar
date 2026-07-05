const { parseRankingOptions } = require("./options");
const { getRankings } = require("../../legacy/services");
const { getAshareRankings } = require("./ashareService");

module.exports = {
  parseRankingOptions,
  getUsRankings: getRankings,
  getAshareRankings
};
