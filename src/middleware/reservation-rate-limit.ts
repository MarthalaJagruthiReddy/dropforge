import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { connectRedis, redis } from "../infrastructure/redis.js";
import { tooManyRequests } from "../shared/errors.js";
import { logger } from "../shared/logger.js";

export async function reservationRateLimit(req: Request, res: Response, next: NextFunction): Promise<void> {
  const identity = req.user?.id ?? req.ip ?? "unknown";
  const window = env.RESERVATION_RATE_LIMIT_WINDOW_SECONDS;
  const bucket = Math.floor(Date.now() / 1000 / window);
  const key = `rate:reservation:${identity}:${bucket}`;

  try {
    await connectRedis();
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, window + 2);
    res.setHeader("x-ratelimit-limit", env.RESERVATION_RATE_LIMIT_MAX);
    res.setHeader("x-ratelimit-remaining", Math.max(0, env.RESERVATION_RATE_LIMIT_MAX - count));
    if (count > env.RESERVATION_RATE_LIMIT_MAX) throw tooManyRequests();
    next();
  } catch (error) {
    if ((error as { code?: string }).code === "RATE_LIMITED") throw error;
    if (!env.RATE_LIMIT_FAIL_OPEN) throw error;
    logger.warn({ err: error, requestId: req.requestId }, "Redis rate limiter unavailable; failing open");
    next();
  }
}
