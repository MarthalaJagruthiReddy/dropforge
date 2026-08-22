import "dotenv/config";
import { pool } from "../src/infrastructure/db.js";

if (process.env.ALLOW_DB_RESET !== "true") {
  console.error("Refusing to reset database. Set ALLOW_DB_RESET=true to continue.");
  process.exit(1);
}

await pool.query(`
  TRUNCATE TABLE
    audit_logs,
    outbox_events,
    idempotency_keys,
    orders,
    reservations,
    drop_inventory,
    drops,
    refresh_tokens,
    users
  RESTART IDENTITY CASCADE
`);
console.log("DropForge data tables reset.");
await pool.end();
