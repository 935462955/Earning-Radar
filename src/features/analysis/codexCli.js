const path = require("node:path");
const fsSync = require("node:fs");
const { spawn } = require("node:child_process");

const { ROOT } = require("../../config/runtime");

const activeCodexProcesses = new Set();

function isExecutableFile(filePath) {
  try {
    return fsSync.statSync(filePath).isFile() && fsSync.accessSync(filePath, fsSync.constants.X_OK) === undefined;
  } catch {
    return false;
  }
}

function commandHasPath(command) {
  return String(command || "").includes("/") || String(command || "").includes("\\");
}

function executableFromPath(command, extraDirs = []) {
  if (!command || commandHasPath(command)) return "";
  const dirs = [...new Set([...(process.env.PATH || "").split(path.delimiter), ...extraDirs].filter(Boolean))];
  for (const dir of dirs) {
    const candidate = path.join(dir, command);
    if (isExecutableFile(candidate)) return candidate;
  }
  return "";
}

function codexCommandCandidates() {
  return [
    executableFromPath("codex"),
    "/Applications/ChatGPT.app/Contents/Resources/codex",
    "/Applications/Codex.app/Contents/Resources/codex",
    path.join(process.env.HOME || "", ".local/bin/codex"),
    path.join(process.env.HOME || "", ".codex/bin/codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex"
  ].filter(Boolean);
}

function resolveCodexCommand(command = "codex") {
  const configured = String(command || "codex").trim() || "codex";
  if (commandHasPath(configured)) {
    if (isExecutableFile(configured)) return configured;

    // Desktop app upgrades can move the bundled CLI (for example, from
    // Codex.app to ChatGPT.app). Fall back to discovery for stale Codex paths
    // while preserving explicitly configured paths for other executables.
    if (path.basename(configured).toLowerCase() === "codex") {
      const candidate = codexCommandCandidates().find(isExecutableFile);
      if (candidate) return candidate;
    }
    return configured;
  }
  const fromPath = executableFromPath(configured);
  if (fromPath) return fromPath;
  if (configured === "codex") {
    const candidate = codexCommandCandidates().find(isExecutableFile);
    if (candidate) return candidate;
  }
  return configured;
}

function codexCommandSetupHint(command = "codex") {
  const candidate = codexCommandCandidates().find(isExecutableFile);
  if (candidate) {
    return `无法启动 Codex CLI：找不到命令 ${command}。可以把 config/ai.local.json 里的 codex.command 改为绝对路径：${candidate}`;
  }
  return `无法启动 Codex CLI：找不到命令 ${command}。请先安装 Codex CLI，或在 config/ai.local.json 的 codex.command 填写可执行文件绝对路径。`;
}

function spawnWithInput(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd || ROOT,
      env: { ...process.env, ...(options.env || {}) },
      stdio: ["pipe", "pipe", "pipe"]
    });
    activeCodexProcesses.add(child);
    const stdout = [];
    const stderr = [];
    let settled = false;
    let timer = null;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      activeCodexProcesses.delete(child);
      if (error) reject(error);
      else resolve(result);
    };
    timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(new Error(`Codex 分析超时，已超过 ${(options.timeoutMs || 3600000) / 1000} 秒`));
    }, options.timeoutMs || 3600000);
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => {
      if (error.code === "ENOENT" && options.enoentHint) {
        finish(new Error(options.enoentHint));
        return;
      }
      finish(error);
    });
    child.on("close", (code) => {
      const out = Buffer.concat(stdout).toString("utf8");
      const err = Buffer.concat(stderr).toString("utf8");
      if (code !== 0) {
        finish(new Error(`Codex exec 失败，退出码 ${code}: ${err || out}`));
        return;
      }
      finish(null, { stdout: out, stderr: err });
    });
    child.stdin.end(input);
  });
}

function terminateActiveCodexProcesses(signal = "SIGTERM") {
  let count = 0;
  for (const child of activeCodexProcesses) {
    if (child.killed) continue;
    count += 1;
    child.kill(signal);
  }
  return count;
}

function activeCodexProcessCount() {
  return [...activeCodexProcesses].filter((child) => !child.killed).length;
}

module.exports = {
  isExecutableFile,
  commandHasPath,
  executableFromPath,
  codexCommandCandidates,
  resolveCodexCommand,
  codexCommandSetupHint,
  spawnWithInput,
  terminateActiveCodexProcesses,
  activeCodexProcessCount
};
