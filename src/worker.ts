import "dotenv/config";
import { Worker } from "bullmq";
import { env } from "./config/env.js";
import { pool } from "./infrastructure/db.js";
import { dispatchOutboxBatch } from "./infrastructure/outbox.js";
import { closeQueues } from "./infrastructure/queues.js";
import { createBullWorkerConnection } from "./infrastructure/redis.js";
import { expireReservation } from "./modules/reservations/reservation.service.js";
import { logger } from "./shared/logger.js";

const workerConnection = createBullWorkerConnection();
const expiryWorker = new Worker(
  "reservation-expiry",
  async (job) => {
    const reservationId = String(job.data.reservationId);
    const changed = await expireReservation(reservationId);
    logger.info({ jobId: job.id, reservationId, changed }, "reservation expiry processed");
  },
  { connection: workerConnection, concurrency: env.WORKER_CONCURRENCY },
);

const notificationConnection = createBullWorkerConnection();
const notificationWorker = new Worker(
  "notifications",
  async (job) => {
    // Local notification adapter: queueing, retry, and idempotent job boundaries run without external credentials.
    logger.info({ jobId: job.id, event: job.name, payload: job.data }, "notification dispatched (log adapter)");
  },
  { connection: notificationConnection, concurrency: Math.max(2, Math.floor(env.WORKER_CONCURRENCY / 2)) },
);

expiryWorker.on("failed", (job, error) => logger.error({ jobId: job?.id, err: error }, "expiry job failed"));
notificationWorker.on("failed", (job, error) => logger.error({ jobId: job?.id, err: error }, "notification job failed"));

let stopping = false;
async function outboxLoop(): Promise<void> {
  while (!stopping) {
    try {
      let processed = 0;
      do {
        processed = await dispatchOutboxBatch(50);
      } while (processed === 50 && !stopping);
    } catch (error) {
      logger.error({ err: error }, "outbox dispatch failed; will retry");
    }
    await new Promise((resolve) => setTimeout(resolve, env.OUTBOX_POLL_INTERVAL_MS));
  }
}

const outboxPromise = outboxLoop();
logger.info("DropForge worker started");

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "worker shutting down");
  await outboxPromise;
  await Promise.allSettled([expiryWorker.close(), notificationWorker.close(), closeQueues()]);
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
