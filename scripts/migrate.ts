import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../src/infrastructure/db.js";
import { logger } from "../src/shared/logger.js";

async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('dropforge_migrations'))");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const dir = path.join(process.cwd(), "migrations");
    const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();
    for (const filename of files) {
      const exists = await client.query(`SELECT 1 FROM schema_migrations WHERE filename = $1`, [filename]);
      if (exists.rowCount) continue;

      const sql = await readFile(path.join(dir, filename), "utf8");
      logger.info({ filename }, "applying migration");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(`INSERT INTO schema_migrations (filename) VALUES ($1)`, [filename]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('dropforge_migrations'))").catch(() => undefined);
    client.release();
  }
}

migrate()
  .then(async () => {
    logger.info("database migrations complete");
    await pool.end();
  })
  .catch(async (error) => {
    logger.error({ err: error }, "database migration failed");
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
