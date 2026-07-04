const fs = require("node:fs/promises");

async function readJsonFile(filePath) {
  const body = await fs.readFile(filePath, "utf8");
  return JSON.parse(body);
}

module.exports = {
  readJsonFile
};
