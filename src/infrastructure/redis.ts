import { Redis } from "ioredis";
import { env } from "../config/env.js";

// General API/cache client: fail quickly so Redis is never allowed to stall request handling.
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  enableReadyCheck: true,
  lazyConnect: true,
  connectTimeout: 1500,
});

// Queue producers should also fail quickly. The PostgreSQL outbox is the durable retry mechanism.
export function createBullProducerConnection(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    connectTimeout: 1500,
  });
}

// BullMQ workers require blocking/reliable Redis behavior and may wait for Redis to recover.
export function createBullWorkerConnection(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });
}

export async function connectRedis(): Promise<void> {
  if (redis.status === "wait" || redis.status === "end") {
    await redis.connect();
  }
}

export async function pingRedis(): Promise<void> {
  await connectRedis();
  await redis.ping();
}
