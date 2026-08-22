import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool, withTransaction } from "../src/infrastructure/db.js";

async function upsertUser(input: { email: string; password: string; displayName: string; role: string }) {
  const hash = await bcrypt.hash(input.password, 12);
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role
     RETURNING id`,
    [input.email, hash, input.displayName, input.role],
  );
  return result.rows[0]!.id;
}

async function seed(): Promise<void> {
  const password = "Password123!";
  const sellerId = await upsertUser({
    email: "seller@dropforge.dev",
    password,
    displayName: "Demo Seller",
    role: "SELLER",
  });
  await upsertUser({ email: "buyer@dropforge.dev", password, displayName: "Demo Buyer", role: "BUYER" });
  await upsertUser({ email: "admin@dropforge.dev", password, displayName: "Demo Admin", role: "ADMIN" });

  const existing = await pool.query<{ id: string }>(`SELECT id FROM drops WHERE slug = 'demo-sneaker-drop'`);
  let dropId = existing.rows[0]?.id;
  if (!dropId) {
    dropId = await withTransaction(async (client) => {
      const drop = await client.query<{ id: string }>(
        `INSERT INTO drops
          (seller_id, slug, name, description, price_cents, status, starts_at, ends_at, purchase_limit)
         VALUES ($1, 'demo-sneaker-drop', 'DropForge Founder Sneaker',
                 'A seeded limited release used to exercise the reservation system.',
                 24900, 'PUBLISHED', NOW() - INTERVAL '1 minute', NOW() + INTERVAL '24 hours', 1)
         RETURNING id`,
        [sellerId],
      );
      const id = drop.rows[0]!.id;
      await client.query(
        `INSERT INTO drop_inventory (drop_id, total, available, reserved, sold) VALUES ($1, 100, 100, 0, 0)`,
        [id],
      );
      return id;
    });
  }

  console.log("Seed complete");
  console.log("Seller: seller@dropforge.dev / Password123!");
  console.log("Buyer:  buyer@dropforge.dev / Password123!");
  console.log("Admin:  admin@dropforge.dev / Password123!");
  console.log(`Demo drop id: ${dropId}`);
}

seed().finally(() => pool.end());
