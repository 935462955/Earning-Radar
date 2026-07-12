const http = require("node:http");

const { PORT } = require("./src/config/runtime");
const { route } = require("./src/http/routes");
const { terminateActiveCodexProcesses } = require("./src/features/analysis/codexCli");

const server = http.createServer(route);
server.requestTimeout = 0;
server.timeout = 0;

server.listen(PORT, () => {
  console.log(`Earnings radar running at http://localhost:${PORT}`);
});

function shutdown(signal) {
  const killed = terminateActiveCodexProcesses("SIGTERM");
  if (killed) console.log(`Stopping ${killed} active Codex analysis process(es) before ${signal}.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
