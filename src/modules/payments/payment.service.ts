import { sha256 } from "../../shared/hash.js";
import { paymentConfirmations } from "../../infrastructure/metrics.js";
import { withTransaction } from "../../infrastructure/db.js";
import { badRequest, conflict, notFound } from "../../shared/errors.js";
import { invalidateDropCache } from "../drops/drop.service.js";

export interface PaymentResult {
  orderId: string;
  reservationId: string;
  dropId: string;
  amountCents: number;
  status: "PAID";
}

export async function confirmReservationPayment(input: {
  reservationId: string;
  userId: string;
  idempotencyKey: string;
}): Promise<PaymentResult> {
  const requestHash = sha256(`confirm:${input.reservationId}`);

  try {
    const result = await withTransaction(async (client) => {
      const inserted = await client.query<{ key: string }>(
        `INSERT INTO idempotency_keys (user_id, key, request_hash)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING
         RETURNING key`,
        [input.userId, input.idempotencyKey, requestHash],
      );

      if (inserted.rowCount === 0) {
        const existing = await client.query<{
          request_hash: string;
          status: string;
          response_body: PaymentResult | null;
        }>(
          `SELECT request_hash, status, response_body
           FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
          [input.userId, input.idempotencyKey],
        );
        const row = existing.rows[0];
        if (!row) throw conflict("IDEMPOTENCY_CONFLICT", "Unable to resolve idempotency key");
        if (row.request_hash !== requestHash) {
          throw badRequest("IDEMPOTENCY_KEY_REUSED", "Idempotency key was already used for a different request");
        }
        if (row.status === "COMPLETED" && row.response_body) return row.response_body;
        throw conflict("REQUEST_IN_PROGRESS", "A request with this idempotency key is already processing");
      }

      const reservationResult = await client.query<{
        id: string;
        drop_id: string;
        status: string;
        expires_at: Date;
        price_cents: number;
      }>(
        `SELECT r.id, r.drop_id, r.status, r.expires_at, d.price_cents
         FROM reservations r JOIN drops d ON d.id = r.drop_id
         WHERE r.id = $1 AND r.user_id = $2
         FOR UPDATE OF r`,
        [input.reservationId, input.userId],
      );
      const reservation = reservationResult.rows[0];
      if (!reservation) throw notFound("RESERVATION_NOT_FOUND", "Reservation not found");
      if (reservation.status !== "RESERVED") {
        throw conflict("RESERVATION_NOT_PAYABLE", "Reservation is not awaiting payment");
      }
      if (reservation.expires_at <= new Date()) {
        throw conflict("RESERVATION_EXPIRED", "Reservation has expired");
      }

      await client.query(
        `UPDATE reservations SET status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
        [reservation.id],
      );
      await client.query(
        `UPDATE drop_inventory
         SET reserved = reserved - 1, sold = sold + 1, updated_at = NOW()
         WHERE drop_id = $1`,
        [reservation.drop_id],
      );
      const order = await client.query<{ id: string }>(
        `INSERT INTO orders (reservation_id, user_id, drop_id, amount_cents)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [reservation.id, input.userId, reservation.drop_id, reservation.price_cents],
      );

      const response: PaymentResult = {
        orderId: order.rows[0]!.id,
        reservationId: reservation.id,
        dropId: reservation.drop_id,
        amountCents: reservation.price_cents,
        status: "PAID",
      };

      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_id, payload)
         VALUES ('ORDER_CONFIRMED', $1, $2::jsonb)`,
        [order.rows[0]!.id, JSON.stringify(response)],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'PAYMENT_CONFIRMED', 'order', $2, $3::jsonb)`,
        [input.userId, order.rows[0]!.id, JSON.stringify({ reservationId: reservation.id })],
      );
      await client.query(
        `UPDATE idempotency_keys
         SET status = 'COMPLETED', response_status = 200, response_body = $3::jsonb, updated_at = NOW()
         WHERE user_id = $1 AND key = $2`,
        [input.userId, input.idempotencyKey, JSON.stringify(response)],
      );
      return response;
    });
    await invalidateDropCache(result.dropId);
    paymentConfirmations.inc({ outcome: "success" });
    return result;
  } catch (error) {
    paymentConfirmations.inc({ outcome: (error as { code?: string }).code?.toLowerCase() ?? "error" });
    throw error;
  }
}
