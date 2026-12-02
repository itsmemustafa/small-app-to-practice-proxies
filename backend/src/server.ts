import "dotenv/config";
import { readConfig } from "./config.js";
import { createPool } from "./db.js";
import { createApp, createLogger } from "./app.js";

const config = readConfig();
const log = createLogger(config.instanceId);
const pool = createPool(config);
pool.on("error", () =>
  log({ event: "database_error", operation: "idle_connection" }),
);
const server = createApp(config, pool, log).listen(
  config.port,
  config.host,
  () => {
    log({
      event: "startup",
      host: config.host,
      port: config.port,
      lab_endpoints: config.labEnabled,
    });
  },
);
server.on("error", () => {
  log({ event: "listen_error" });
  process.exitCode = 1;
  void pool.end();
});
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  log({ event: "shutdown" });
  const deadline = setTimeout(() => process.exit(1), 10000).unref();
  server.close(() => {
    void pool.end().finally(() => {
      clearTimeout(deadline);
    });
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
