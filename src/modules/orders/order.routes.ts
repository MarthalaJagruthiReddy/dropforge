import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../auth/auth.middleware.js";
import { getUserOrder, listUserOrders } from "./order.service.js";

const uuid = z.string().uuid();
export const orderRouter = Router();

orderRouter.get("/", authenticate, async (req, res) => {
  const query = z.object({
    limit: z.coerce.number().int().positive().max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  }).parse(req.query);
  res.json({ items: await listUserOrders(req.user!.id, query.limit, query.offset) });
});

orderRouter.get("/:id", authenticate, async (req, res) => {
  const id = uuid.parse(req.params.id);
  res.json({ order: await getUserOrder(req.user!.id, id) });
});
