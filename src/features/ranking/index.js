const { parseRankingOptions } = require("./options");
const {
  getRankings,
  getAshareRankings
} = require("../../legacy/services");

module.exports = {
  parseRankingOptions,
  getUsRankings: getRankings,
  getAshareRankings
};
