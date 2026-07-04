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
const children = [];
let shuttingDown = false;

function spawnChild(label, command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: "inherit"
  });
  children.push(child);
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    if (code === 0 || signal === "SIGTERM" || signal === "SIGINT") return;
    console.error(`[dev] ${label} exited with ${signal || code}`);
    shutdown(code || 1);
  });
  return child;
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 150).unref();
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log(`[dev] API server: http://localhost:${BACKEND_PORT}`);
console.log(`[dev] Vite app:   http://localhost:${FRONTEND_PORT}`);

spawnChild("api", process.execPath, ["--watch", "server.js"], {
  PORT: BACKEND_PORT,
  NODE_ENV: process.env.NODE_ENV || "development"
});
spawnChild("vite", viteCommand, ["--host", "127.0.0.1", "--port", FRONTEND_PORT], {
  API_PORT: BACKEND_PORT
});
