import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../src/infrastructure/db.js";

interface LoadConfig {
  dropId: string;
  users: number;
  inventory: number;
  generatedAt: string;
}

const configPath = path.join(process.cwd(), "load-tests", "config.json");
const config = JSON.parse(await readFile(configPath, "utf8")) as LoadConfig;

const inventoryResult = await pool.query<{
  total: number;
  available: number;
  reserved: number;
  sold: number;
}>(
  `SELECT total, available, reserved, sold FROM drop_inventory WHERE drop_id = $1`,
  [config.dropId],
);
const inventory = inventoryResult.rows[0];
if (!inventory) throw new Error(`Drop ${config.dropId} not found`);

const reservations = await pool.query<{ status: string; count: string }>(
  `SELECT status, COUNT(*)::text AS count
   FROM reservations WHERE drop_id = $1 GROUP BY status ORDER BY status`,
  [config.dropId],
);
const orders = await pool.query<{ count: string }>(
  `SELECT COUNT(*)::text AS count FROM orders WHERE drop_id = $1`,
  [config.dropId],
);

const sum = inventory.available + inventory.reserved + inventory.sold;
const activeOrCompleted = reservations.rows
  .filter((row) => row.status === "RESERVED" || row.status === "COMPLETED")
  .reduce((total, row) => total + Number(row.count), 0);

const checks = [
  ["inventory sum equals total", sum === inventory.total],
  ["no negative inventory", inventory.available >= 0 && inventory.reserved >= 0 && inventory.sold >= 0],
  ["active/completed reservations do not exceed total", activeOrCompleted <= inventory.total],
  ["sold count equals order count", inventory.sold === Number(orders.rows[0]!.count)],
] as const;

console.log(`Load drop: ${config.dropId}`);
console.table({ inventory });
console.table(reservations.rows.map((row) => ({ status: row.status, count: Number(row.count) })));
for (const [name, passed] of checks) console.log(`${passed ? "PASS" : "FAIL"} - ${name}`);

await pool.end();
if (checks.some(([, passed]) => !passed)) process.exit(1);
