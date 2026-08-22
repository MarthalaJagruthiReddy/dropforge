import "dotenv/config";
import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { pool, withTransaction } from "../../src/infrastructure/db.js";
import { confirmReservationPayment } from "../../src/modules/payments/payment.service.js";
import { expireReservation, reserveDrop } from "../../src/modules/reservations/reservation.service.js";

if (process.env.NODE_ENV !== "test" || !process.env.DATABASE_URL?.includes("test")) {
  throw new Error("Integration tests refuse to run unless NODE_ENV=test and DATABASE_URL contains 'test'.");
}

async function resetData() {
  await pool.query(`
    TRUNCATE TABLE
      audit_logs, outbox_events, idempotency_keys, orders, reservations,
      drop_inventory, drops, refresh_tokens, users
    RESTART IDENTITY CASCADE
  `);
}

async function createUser(email: string, role = "BUYER"): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name, role)
     VALUES ($1, 'unused', $1, $2) RETURNING id`,
    [email, role],
  );
  return result.rows[0]!.id;
}

async function createPublishedDrop(sellerId: string, inventory: number): Promise<string> {
  return withTransaction(async (client) => {
    const result = await client.query<{ id: string }>(
      `INSERT INTO drops
        (seller_id, slug, name, description, price_cents, status, starts_at, ends_at, purchase_limit)
       VALUES ($1, $2, 'Integration Drop', '', 25000, 'PUBLISHED', NOW() - INTERVAL '1 minute',
               NOW() + INTERVAL '1 hour', 1)
       RETURNING id`,
      [sellerId, `test-${Date.now()}-${Math.random()}`],
    );
    const dropId = result.rows[0]!.id;
    await client.query(
      `INSERT INTO drop_inventory (drop_id, total, available, reserved, sold) VALUES ($1,$2,$2,0,0)`,
      [dropId, inventory],
    );
    return dropId;
  });
}

beforeEach(resetData);

describe("DropForge integration invariants", () => {
  it("never oversells under concurrent reservation attempts", async () => {
    const sellerId = await createUser("seller-concurrency@test.dev", "SELLER");
    const dropId = await createPublishedDrop(sellerId, 50);
    const users = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name, role)
       SELECT 'concurrent-' || g || '@test.dev', 'unused', 'User ' || g, 'BUYER'
       FROM generate_series(1, 250) g RETURNING id`,
    );

    const results = await Promise.allSettled(users.rows.map((user) => reserveDrop({ dropId, userId: user.id })));
    const successes = results.filter((result) => result.status === "fulfilled");
    expect(successes).toHaveLength(50);

    const inventory = await pool.query<{ available: number; reserved: number; sold: number; total: number }>(
      `SELECT available, reserved, sold, total FROM drop_inventory WHERE drop_id = $1`,
      [dropId],
    );
    expect(inventory.rows[0]).toEqual({ available: 0, reserved: 50, sold: 0, total: 50 });
    const count = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM reservations WHERE drop_id = $1 AND status = 'RESERVED'`,
      [dropId],
    );
    expect(Number(count.rows[0]!.count)).toBe(50);
  }, 60_000);

  it("expires a reservation exactly once and restores exactly one inventory unit", async () => {
    const sellerId = await createUser("seller-expiry@test.dev", "SELLER");
    const buyerId = await createUser("buyer-expiry@test.dev");
    const dropId = await createPublishedDrop(sellerId, 1);
    const reservation = await reserveDrop({ dropId, userId: buyerId });
    await pool.query(`UPDATE reservations SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [reservation.id]);

    expect(await expireReservation(reservation.id)).toBe(true);
    expect(await expireReservation(reservation.id)).toBe(false);

    const inventory = await pool.query<{ available: number; reserved: number; sold: number }>(
      `SELECT available, reserved, sold FROM drop_inventory WHERE drop_id = $1`,
      [dropId],
    );
    expect(inventory.rows[0]).toEqual({ available: 1, reserved: 0, sold: 0 });
  });

  it("makes payment confirmation idempotent", async () => {
    const sellerId = await createUser("seller-payment@test.dev", "SELLER");
    const buyerId = await createUser("buyer-payment@test.dev");
    const dropId = await createPublishedDrop(sellerId, 1);
    const reservation = await reserveDrop({ dropId, userId: buyerId });

    const first = await confirmReservationPayment({
      reservationId: reservation.id,
      userId: buyerId,
      idempotencyKey: "payment-test-key-123",
    });
    const second = await confirmReservationPayment({
      reservationId: reservation.id,
      userId: buyerId,
      idempotencyKey: "payment-test-key-123",
    });

    expect(second.orderId).toBe(first.orderId);
    const orders = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM orders`);
    expect(Number(orders.rows[0]!.count)).toBe(1);
    const inventory = await pool.query<{ available: number; reserved: number; sold: number }>(
      `SELECT available, reserved, sold FROM drop_inventory WHERE drop_id = $1`,
      [dropId],
    );
    expect(inventory.rows[0]).toEqual({ available: 0, reserved: 0, sold: 1 });
  });

  it("supports register and login through the Express API", async () => {
    const app = createApp();
    const registered = await request(app).post("/api/v1/auth/register").send({
      email: "api-user@test.dev",
      password: "Password123!",
      displayName: "API User",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.tokens.accessToken).toBeTypeOf("string");

    const loggedIn = await request(app).post("/api/v1/auth/login").send({
      email: "api-user@test.dev",
      password: "Password123!",
    });
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body.user.email).toBe("api-user@test.dev");
  });
});
