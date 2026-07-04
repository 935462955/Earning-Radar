const {
  getAshareCompanyProfiles
} = require("../../legacy/services");
const { getUsCompanyProfiles } = require("./service");

module.exports = {
  getUsCompanyProfiles,
  getAshareCompanyProfiles
};
