const { getCalendar } = require("./us");
const { getAshareCalendar } = require("../../legacy/services");

module.exports = {
  getUsCalendar: getCalendar,
  getAshareCalendar
};
