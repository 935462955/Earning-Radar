const { getResearchAnalysis } = require("./service");
const {
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  reviseResearchJob
} = require("./jobs");

module.exports = {
  getResearchAnalysis,
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  reviseResearchJob
};
