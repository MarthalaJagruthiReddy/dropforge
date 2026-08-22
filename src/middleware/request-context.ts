import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { httpDuration } from "../infrastructure/metrics.js";
import { logger } from "../shared/logger.js";

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  req.requestId = incoming && incoming.length <= 128 ? incoming : randomUUID();
  res.setHeader("x-request-id", req.requestId);

  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1_000_000_000;
    const route = req.route?.path ? `${req.baseUrl}${String(req.route.path)}` : "unmatched";
    httpDuration.observe({ method: req.method, route, status: String(res.statusCode) }, seconds);
    logger.info(
      {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Math.round(seconds * 1000),
        userId: req.user?.id,
      },
      "request completed",
    );
  });

  next();
}
