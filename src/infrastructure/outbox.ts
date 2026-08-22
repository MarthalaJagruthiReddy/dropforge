import { withTransaction } from "./db.js";
import { notificationQueue, reservationExpiryQueue } from "./queues.js";
import { logger } from "../shared/logger.js";

interface OutboxRow {
  id: string;
  event_type: "RESERVATION_CREATED" | "ORDER_CONFIRMED";
  aggregate_id: string;
  payload: Record<string, unknown>;
}

export async function dispatchOutboxBatch(limit = 50): Promise<number> {
  return withTransaction(async (client) => {
    const result = await client.query<OutboxRow>(
      `SELECT id, event_type, aggregate_id, payload
       FROM outbox_events
       WHERE processed_at IS NULL
       ORDER BY created_at
       FOR UPDATE SKIP LOCKED
       LIMIT $1`,
      [limit],
    );

    for (const event of result.rows) {
      if (event.event_type === "RESERVATION_CREATED") {
        const expiresAt = new Date(String(event.payload.expiresAt));
        const delay = Math.max(0, expiresAt.getTime() - Date.now());
        await reservationExpiryQueue.add(
          "expire-reservation",
          { reservationId: String(event.payload.reservationId) },
          { delay, jobId: `expire-${event.aggregate_id}` },
        );
      } else if (event.event_type === "ORDER_CONFIRMED") {
        await notificationQueue.add(
          "order-confirmed",
          event.payload,
          { jobId: `order-confirmed-${event.aggregate_id}` },
        );
      } else {
        logger.warn({ event }, "unknown outbox event type; marking processed");
      }

      await client.query(`UPDATE outbox_events SET processed_at = NOW() WHERE id = $1`, [event.id]);
    }

    return result.rowCount ?? 0;
  });
}
