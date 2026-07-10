const { getResearchAnalysis } = require("./service");
const {
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  retryResearchJob,
  reviseResearchJob
} = require("./jobs");

module.exports = {
  getResearchAnalysis,
  createResearchJob,
  getResearchJob,
  getLatestResearchJob,
  listResearchJobs,
  approveResearchJob,
  retryResearchJob,
  reviseResearchJob
};
