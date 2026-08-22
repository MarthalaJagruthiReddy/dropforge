import { Queue } from "bullmq";
import { createBullProducerConnection } from "./redis.js";

export const reservationExpiryQueue = new Queue("reservation-expiry", {
  connection: createBullProducerConnection(),
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

export const notificationQueue = new Queue("notifications", {
  connection: createBullProducerConnection(),
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

export async function closeQueues(): Promise<void> {
  await Promise.all([reservationExpiryQueue.close(), notificationQueue.close()]);
}
