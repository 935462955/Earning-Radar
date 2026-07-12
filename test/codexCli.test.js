const test = require("node:test");
const assert = require("node:assert/strict");

const {
  spawnWithInput,
  terminateActiveCodexProcesses,
  activeCodexProcessCount
} = require("../src/features/analysis/codexCli");

test("codex CLI process registry clears completed and terminated children", async () => {
  const completed = await spawnWithInput(
    process.execPath,
    ["-e", "process.stdin.on('data', (chunk) => process.stdout.write(String(chunk).toUpperCase()))"],
    "ok",
    { timeoutMs: 5000 }
  );
  assert.equal(completed.stdout, "OK");
  assert.equal(activeCodexProcessCount(), 0);

  const longRunning = spawnWithInput(
    process.execPath,
    ["-e", "process.stdin.resume(); setInterval(() => {}, 1000)"],
    "wait",
    { timeoutMs: 30000 }
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(activeCodexProcessCount(), 1);
  assert.equal(terminateActiveCodexProcesses(), 1);
  await assert.rejects(longRunning, /Codex exec 失败|SIGTERM/);
  assert.equal(activeCodexProcessCount(), 0);
});
