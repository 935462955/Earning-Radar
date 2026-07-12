#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const BACKEND_PORT = String(process.env.PORT || 4173);
const FRONTEND_PORT = String(process.env.VITE_PORT || 5173);
const isWindows = process.platform === "win32";
const viteBinPath = path.join(ROOT, "node_modules", ".bin", isWindows ? "vite.cmd" : "vite");
const viteCommand = fs.existsSync(viteBinPath) ? viteBinPath : isWindows ? "vite.cmd" : "vite";
const children = new Set();
const watchBackend = !["0", "false", "no", "off"].includes(String(process.env.DEV_SERVER_WATCH ?? "1").toLowerCase());
const serverOnly = ["1", "true", "yes", "on"].includes(String(process.env.DEV_SERVER_ONLY || "").toLowerCase());
let shuttingDown = false;
let apiChild = null;
let apiRestarting = false;
let restartTimer = null;
let deferredRestartReason = "";

function spawnChild(label, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: "inherit"
  });
  children.add(child);
  child.on("exit", (code, signal) => {
    children.delete(child);
    if (shuttingDown) return;
    if (code === 0 || signal === "SIGTERM" || signal === "SIGINT") return;
    console.error(`[dev] ${label} exited with ${signal || code}`);
    shutdown(code || 1);
  });
  return child;
}

function spawnApi() {
  apiChild = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: BACKEND_PORT,
      NODE_ENV: process.env.NODE_ENV || "development"
    },
    stdio: "inherit"
  });
  children.add(apiChild);
  apiChild.on("exit", (code, signal) => {
    children.delete(apiChild);
    if (shuttingDown) return;
    if (apiRestarting) {
      apiRestarting = false;
      spawnApi();
      return;
    }
    if (code === 0 || signal === "SIGTERM" || signal === "SIGINT") return;
    console.error(`[dev] api exited with ${signal || code}`);
    shutdown(code || 1);
  });
  return apiChild;
}

async function activeAnalysisCount() {
  try {
    const response = await fetch(`http://127.0.0.1:${BACKEND_PORT}/api/financials/analyze/active`);
    if (!response.ok) return 0;
    const payload = await response.json();
    return Math.max(0, Number(payload.active) || 0);
  } catch {
    return 0;
  }
}

async function restartApiWhenIdle() {
  restartTimer = null;
  if (shuttingDown) return;
  const active = await activeAnalysisCount();
  if (active > 0) {
    console.log(`[dev] API restart deferred: ${active} financial analysis request(s) still running.`);
    restartTimer = setTimeout(restartApiWhenIdle, 3000);
    restartTimer.unref?.();
    return;
  }
  const reason = deferredRestartReason || "backend file changed";
  deferredRestartReason = "";
  console.log(`[dev] Restarting API: ${reason}`);
  if (!apiChild || apiChild.killed) {
    spawnApi();
    return;
  }
  apiRestarting = true;
  apiChild.kill("SIGTERM");
  setTimeout(() => {
    if (apiRestarting && apiChild && !apiChild.killed) apiChild.kill("SIGKILL");
  }, 1500).unref();
}

function requestApiRestart(reason) {
  deferredRestartReason = reason || "backend file changed";
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = setTimeout(restartApiWhenIdle, 200);
  restartTimer.unref?.();
}

function shouldIgnoreBackendWatch(filename = "") {
  const value = String(filename || "");
  return (
    !value ||
    value.includes(`${path.sep}.cache${path.sep}`) ||
    value.includes(`${path.sep}node_modules${path.sep}`) ||
    value.endsWith("~") ||
    value.endsWith(".swp") ||
    value.endsWith(".tmp")
  );
}

function watchBackendFiles() {
  if (!watchBackend) return;
  const targets = ["server.js", "src", "config"]
    .map((item) => path.join(ROOT, item))
    .filter((target) => fs.existsSync(target));
  for (const target of targets) {
    const stat = fs.statSync(target);
    const watcher = fs.watch(target, { recursive: stat.isDirectory() }, (_event, filename) => {
      if (shouldIgnoreBackendWatch(filename)) return;
      requestApiRestart(filename ? String(filename) : path.basename(target));
    });
    watcher.on("error", (error) => {
      console.error(`[dev] backend watcher error on ${target}: ${error.message}`);
    });
    process.on("exit", () => watcher.close());
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (restartTimer) clearTimeout(restartTimer);
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 150).unref();
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log(`[dev] API server: http://localhost:${BACKEND_PORT}`);
if (!serverOnly) console.log(`[dev] Vite app:   http://localhost:${FRONTEND_PORT}`);
console.log(`[dev] API hot reload: ${watchBackend ? "on (deferred while analysis is running)" : "off"}`);

spawnApi();
watchBackendFiles();
if (!serverOnly) {
  spawnChild("vite", viteCommand, ["--host", "127.0.0.1", "--port", FRONTEND_PORT], {
    API_PORT: BACKEND_PORT
  });
}
