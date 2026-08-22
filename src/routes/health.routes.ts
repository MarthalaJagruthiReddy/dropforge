import { Router } from "express";
import { env } from "../config/env.js";
import { pingDatabase } from "../infrastructure/db.js";
import { pingRedis } from "../infrastructure/redis.js";
import { register } from "../infrastructure/metrics.js";

export const healthRouter = Router();

healthRouter.get("/live", (_req, res) => {
  res.json({ status: "ok" });
});

healthRouter.get("/ready", async (_req, res) => {
  let database = "up";
  let redis = "up";
  try {
    await pingDatabase();
  } catch {
    database = "down";
  }
  try {
    await pingRedis();
  } catch {
    redis = "down";
  }

  const redisIsRequired = !env.RATE_LIMIT_FAIL_OPEN;
  const ready = database === "up" && (!redisIsRequired || redis === "up");
  res.status(ready ? 200 : 503).json({
    status: ready ? (redis === "up" ? "ready" : "degraded") : "not_ready",
    dependencies: { database, redis },
  });
});

healthRouter.get("/metrics", async (_req, res) => {
  res.setHeader("Content-Type", register.contentType);
  res.send(await register.metrics());
});
