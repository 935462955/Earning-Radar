const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs/promises");

const { CACHE_DIR } = require("../config/runtime");
const { readJsonFile } = require("./jsonFile");

function hashKey(value) {
  return crypto.createHash("sha1").update(String(value)).digest("hex");
}

async function ensureCacheDir() {
  await fs.mkdir(CACHE_DIR, { recursive: true });
}

async function readJson(file) {
  return readJsonFile(file);
}

async function readCache(name, maxAgeMs) {
  try {
    const file = path.join(CACHE_DIR, name);
    const stat = await fs.stat(file);
    if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
    return await readJson(file);
  } catch {
    return null;
  }
}

async function writeCache(name, payload) {
  await ensureCacheDir();
  const file = path.join(CACHE_DIR, name);
  await fs.writeFile(file, JSON.stringify(payload, null, 2));
}

module.exports = {
  hashKey,
  ensureCacheDir,
  readJson,
  readCache,
  writeCache
};
