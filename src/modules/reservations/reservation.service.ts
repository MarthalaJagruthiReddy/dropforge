import { env } from "../../config/env.js";
import { reservationAttempts } from "../../infrastructure/metrics.js";
import { pool, withTransaction } from "../../infrastructure/db.js";
import { conflict, notFound } from "../../shared/errors.js";
import { assertDropReservable } from "../drops/drop-policy.js";
import { invalidateDropCache } from "../drops/drop.service.js";

export interface ReservationView {
  id: string;
  dropId: string;
  userId: string;
  status: "RESERVED" | "COMPLETED" | "CANCELLED" | "EXPIRED";
  expiresAt: Date;
  createdAt: Date;
}

interface ReservationRow {
  id: string;
  drop_id: string;
  user_id: string;
  status: ReservationView["status"];
  expires_at: Date;
  created_at: Date;
}

function toView(row: ReservationRow): ReservationView {
  return {
    id: row.id,
    dropId: row.drop_id,
    userId: row.user_id,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export async function reserveDrop(input: { dropId: string; userId: string }): Promise<ReservationView> {
  try {
    const reservation = await withTransaction(async (client) => {
      const dropResult = await client.query<{
        status: string;
        starts_at: Date;
        ends_at: Date | null;
      }>(`SELECT status, starts_at, ends_at FROM drops WHERE id = $1`, [input.dropId]);
      const drop = dropResult.rows[0];
      if (!drop) throw notFound("DROP_NOT_FOUND", "Drop not found");
      assertDropReservable({ status: drop.status, startsAt: drop.starts_at, endsAt: drop.ends_at });

      const inventoryResult = await client.query<{ available: number }>(
        `UPDATE drop_inventory
         SET available = available - 1,
             reserved = reserved + 1,
             updated_at = NOW()
         WHERE drop_id = $1 AND available > 0
         RETURNING available`,
        [input.dropId],
      );
      const inventory = inventoryResult.rows[0];
      if (!inventory) throw conflict("SOLD_OUT", "This drop is sold out");

      let created;
      try {
        const reservationResult = await client.query<ReservationRow>(
          `INSERT INTO reservations (drop_id, user_id, expires_at)
           VALUES ($1, $2, NOW() + ($3::int * INTERVAL '1 second'))
           RETURNING id, drop_id, user_id, status, expires_at, created_at`,
          [input.dropId, input.userId, env.RESERVATION_TTL_SECONDS],
        );
        created = reservationResult.rows[0]!;
      } catch (error) {
        if ((error as { code?: string }).code === "23505") {
          throw conflict("ALREADY_RESERVED", "You already have an active or completed reservation for this drop");
        }
        throw error;
      }

      await client.query(
        `INSERT INTO outbox_events (event_type, aggregate_id, payload)
         VALUES ('RESERVATION_CREATED', $1, $2::jsonb)`,
        [created.id, JSON.stringify({ reservationId: created.id, expiresAt: created.expires_at.toISOString() })],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'INVENTORY_RESERVED', 'reservation', $2, $3::jsonb)`,
        [input.userId, created.id, JSON.stringify({ dropId: input.dropId })],
      );

      if (inventory.available === 0) {
        await client.query(`UPDATE drops SET status = 'SOLD_OUT', updated_at = NOW() WHERE id = $1`, [input.dropId]);
      }

      return toView(created);
    });
    await invalidateDropCache(input.dropId);
    reservationAttempts.inc({ outcome: "success" });
    return reservation;
  } catch (error) {
    const code = (error as { code?: string }).code ?? "error";
    reservationAttempts.inc({ outcome: code.toLowerCase() });
    throw error;
  }
}

export async function getReservation(input: { reservationId: string; userId: string }): Promise<ReservationView> {
  const result = await pool.query<ReservationRow>(
    `SELECT id, drop_id, user_id, status, expires_at, created_at
     FROM reservations WHERE id = $1 AND user_id = $2`,
    [input.reservationId, input.userId],
  );
  const row = result.rows[0];
  if (!row) throw notFound("RESERVATION_NOT_FOUND", "Reservation not found");
  return toView(row);
}

export async function cancelReservation(input: { reservationId: string; userId: string }): Promise<ReservationView> {
  const reservation = await withTransaction(async (client) => {
    const updated = await client.query<ReservationRow>(
      `UPDATE reservations
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status = 'RESERVED'
       RETURNING id, drop_id, user_id, status, expires_at, created_at`,
      [input.reservationId, input.userId],
    );
    const row = updated.rows[0];
    if (!row) throw conflict("RESERVATION_NOT_CANCELLABLE", "Reservation is not active or does not exist");

    await client.query(
      `UPDATE drop_inventory
       SET available = available + 1, reserved = reserved - 1, updated_at = NOW()
       WHERE drop_id = $1`,
      [row.drop_id],
    );
    await client.query(
      `UPDATE drops
       SET status = 'PUBLISHED', updated_at = NOW()
       WHERE id = $1 AND status = 'SOLD_OUT' AND (ends_at IS NULL OR ends_at > NOW())`,
      [row.drop_id],
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id)
       VALUES ($1, 'RESERVATION_CANCELLED', 'reservation', $2)`,
      [input.userId, row.id],
    );
    return toView(row);
  });
  await invalidateDropCache(reservation.dropId);
  return reservation;
}

export async function expireReservation(reservationId: string): Promise<boolean> {
  const dropId = await withTransaction(async (client) => {
    const updated = await client.query<{ drop_id: string }>(
      `UPDATE reservations
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE id = $1 AND status = 'RESERVED' AND expires_at <= NOW()
       RETURNING drop_id`,
      [reservationId],
    );
    const row = updated.rows[0];
    if (!row) return null;

    await client.query(
      `UPDATE drop_inventory
       SET available = available + 1, reserved = reserved - 1, updated_at = NOW()
       WHERE drop_id = $1`,
      [row.drop_id],
    );
    await client.query(
      `UPDATE drops
       SET status = 'PUBLISHED', updated_at = NOW()
       WHERE id = $1 AND status = 'SOLD_OUT' AND (ends_at IS NULL OR ends_at > NOW())`,
      [row.drop_id],
    );
    await client.query(
      `INSERT INTO audit_logs (action, entity_type, entity_id)
       VALUES ('RESERVATION_EXPIRED', 'reservation', $1)`,
      [reservationId],
    );
    return row.drop_id;
  });
  if (!dropId) return false;
  await invalidateDropCache(dropId);
  return true;
}
