import { pool } from "../../infrastructure/db.js";
import { notFound } from "../../shared/errors.js";

export interface OrderView {
  id: string;
  reservationId: string;
  dropId: string;
  userId: string;
  amountCents: number;
  status: "PAID" | "REFUNDED";
  createdAt: Date;
  dropName: string;
}

interface OrderRow {
  id: string;
  reservation_id: string;
  drop_id: string;
  user_id: string;
  amount_cents: number;
  status: OrderView["status"];
  created_at: Date;
  drop_name: string;
}

function toView(row: OrderRow): OrderView {
  return {
    id: row.id,
    reservationId: row.reservation_id,
    dropId: row.drop_id,
    userId: row.user_id,
    amountCents: row.amount_cents,
    status: row.status,
    createdAt: row.created_at,
    dropName: row.drop_name,
  };
}

export async function listUserOrders(userId: string, limit: number, offset: number): Promise<OrderView[]> {
  const result = await pool.query<OrderRow>(
    `SELECT o.id, o.reservation_id, o.drop_id, o.user_id, o.amount_cents, o.status, o.created_at,
            d.name AS drop_name
     FROM orders o JOIN drops d ON d.id = o.drop_id
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return result.rows.map(toView);
}

export async function getUserOrder(userId: string, orderId: string): Promise<OrderView> {
  const result = await pool.query<OrderRow>(
    `SELECT o.id, o.reservation_id, o.drop_id, o.user_id, o.amount_cents, o.status, o.created_at,
            d.name AS drop_name
     FROM orders o JOIN drops d ON d.id = o.drop_id
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId],
  );
  const row = result.rows[0];
  if (!row) throw notFound("ORDER_NOT_FOUND", "Order not found");
  return toView(row);
}
