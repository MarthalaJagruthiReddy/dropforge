import { randomUUID } from "node:crypto";
import { pool, withTransaction } from "../../infrastructure/db.js";
import { connectRedis, redis } from "../../infrastructure/redis.js";
import { conflict, forbidden, notFound } from "../../shared/errors.js";
import { logger } from "../../shared/logger.js";
import { slugify } from "../../shared/slug.js";
import type { UserRole } from "../auth/auth.types.js";

export interface DropView {
  id: string;
  sellerId: string;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  status: string;
  startsAt: Date;
  endsAt: Date | null;
  purchaseLimit: number;
  inventory: { total: number; available: number; reserved: number; sold: number };
}

interface DropRow {
  id: string;
  seller_id: string;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  status: string;
  starts_at: Date;
  ends_at: Date | null;
  purchase_limit: number;
  total: number;
  available: number;
  reserved: number;
  sold: number;
}

function toView(row: DropRow): DropView {
  return {
    id: row.id,
    sellerId: row.seller_id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    purchaseLimit: row.purchase_limit,
    inventory: {
      total: row.total,
      available: row.available,
      reserved: row.reserved,
      sold: row.sold,
    },
  };
}

export async function invalidateDropCache(id: string): Promise<void> {
  try {
    await connectRedis();
    await redis.del(`drop:${id}`);
  } catch (error) {
    logger.warn({ err: error, dropId: id }, "drop cache invalidation failed");
  }
}

export async function createDrop(input: {
  sellerId: string;
  name: string;
  slug?: string;
  description: string;
  priceCents: number;
  inventory: number;
  startsAt: Date;
  endsAt: Date | null;
  purchaseLimit: number;
}): Promise<DropView> {
  const baseSlug = slugify(input.slug ?? input.name) || `drop-${randomUUID().slice(0, 8)}`;
  try {
    const id = await withTransaction(async (client) => {
      const drop = await client.query<{ id: string }>(
        `INSERT INTO drops
          (seller_id, slug, name, description, price_cents, starts_at, ends_at, purchase_limit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id`,
        [
          input.sellerId,
          baseSlug,
          input.name,
          input.description,
          input.priceCents,
          input.startsAt,
          input.endsAt,
          input.purchaseLimit,
        ],
      );
      const dropId = drop.rows[0]!.id;
      await client.query(
        `INSERT INTO drop_inventory (drop_id, total, available, reserved, sold)
         VALUES ($1, $2, $2, 0, 0)`,
        [dropId, input.inventory],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
         VALUES ($1, 'DROP_CREATED', 'drop', $2, $3::jsonb)`,
        [input.sellerId, dropId, JSON.stringify({ inventory: input.inventory })],
      );
      return dropId;
    });
    return (await getDropById(id))!;
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw conflict("SLUG_ALREADY_EXISTS", "A drop with this slug already exists");
    }
    throw error;
  }
}

export async function publishDrop(input: {
  dropId: string;
  actorId: string;
  role: UserRole;
}): Promise<DropView> {
  const result = await pool.query<{ seller_id: string; status: string; ends_at: Date | null }>(
    `SELECT seller_id, status, ends_at FROM drops WHERE id = $1`,
    [input.dropId],
  );
  const drop = result.rows[0];
  if (!drop) throw notFound("DROP_NOT_FOUND", "Drop not found");
  if (input.role !== "ADMIN" && drop.seller_id !== input.actorId) throw forbidden();
  if (drop.status !== "DRAFT") throw conflict("DROP_ALREADY_PUBLISHED", "Drop is already published");
  if (drop.ends_at && drop.ends_at <= new Date()) throw conflict("DROP_ENDED", "Cannot publish an ended drop");

  await pool.query(`UPDATE drops SET status = 'PUBLISHED', updated_at = NOW() WHERE id = $1`, [input.dropId]);
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id)
     VALUES ($1, 'DROP_PUBLISHED', 'drop', $2)`,
    [input.actorId, input.dropId],
  );
  await invalidateDropCache(input.dropId);
  return (await getDropById(input.dropId))!;
}

export async function getDropById(id: string): Promise<DropView | null> {
  const key = `drop:${id}`;
  try {
    await connectRedis();
    const cached = await redis.get(key);
    if (cached) {
      const parsed = JSON.parse(cached) as Omit<DropView, "startsAt" | "endsAt"> & {
        startsAt: string;
        endsAt: string | null;
      };
      return {
        ...parsed,
        startsAt: new Date(parsed.startsAt),
        endsAt: parsed.endsAt ? new Date(parsed.endsAt) : null,
      };
    }
  } catch (error) {
    logger.warn({ err: error, dropId: id }, "drop cache read failed");
  }

  const result = await pool.query<DropRow>(
    `SELECT d.id, d.seller_id, d.slug, d.name, d.description, d.price_cents,
            d.status, d.starts_at, d.ends_at, d.purchase_limit,
            i.total, i.available, i.reserved, i.sold
     FROM drops d JOIN drop_inventory i ON i.drop_id = d.id
     WHERE d.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return null;
  const view = toView(row);
  try {
    await connectRedis();
    await redis.set(key, JSON.stringify(view), "EX", 15);
  } catch (error) {
    logger.warn({ err: error, dropId: id }, "drop cache write failed");
  }
  return view;
}

export async function listDrops(limit: number, offset: number): Promise<DropView[]> {
  const result = await pool.query<DropRow>(
    `SELECT d.id, d.seller_id, d.slug, d.name, d.description, d.price_cents,
            d.status, d.starts_at, d.ends_at, d.purchase_limit,
            i.total, i.available, i.reserved, i.sold
     FROM drops d JOIN drop_inventory i ON i.drop_id = d.id
     WHERE d.status <> 'DRAFT'
     ORDER BY d.starts_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return result.rows.map(toView);
}
