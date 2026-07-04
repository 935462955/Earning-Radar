const http = require("node:http");

const { PORT } = require("./src/legacy/services");
const { route } = require("./src/http/routes");

const server = http.createServer(route);

server.listen(PORT, () => {
  console.log(`Earnings radar running at http://localhost:${PORT}`);
});
