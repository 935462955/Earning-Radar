const { PORT, SEC_USER_AGENT } = require("../../config/runtime");
const { loadUniverse } = require("../universe");

async function getStatus() {
  const universe = await loadUniverse();
  return {
    ok: true,
    port: PORT,
    universeSize: universe.symbols.length,
    secUserAgent: SEC_USER_AGENT,
    now: new Date().toISOString()
  };
}

module.exports = {
  getStatus
};
