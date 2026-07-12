const { getCalendar } = require("./us");
const { getAshareCalendar } = require("./ashare");
const { getHkCalendar } = require("./hk");

module.exports = {
  getUsCalendar: getCalendar,
  getAshareCalendar,
  getHkCalendar
};
