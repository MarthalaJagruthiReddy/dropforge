import "dotenv/config";
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./infrastructure/db.js";
import { redis } from "./infrastructure/redis.js";
import { logger } from "./shared/logger.js";

const app = createApp();
const server = createServer(app);

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "DropForge API listening");
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "API shutting down");

  server.close(async (error) => {
    if (error) logger.error({ err: error }, "HTTP server shutdown error");
    await pool.end();
    redis.disconnect();
    process.exit(error ? 1 : 0);
  });

  setTimeout(() => {
    logger.error("forced shutdown after grace period");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
