import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "../auth/auth.middleware.js";
import { createDrop, getDropById, listDrops, publishDrop } from "./drop.service.js";
import { notFound } from "../../shared/errors.js";

const uuid = z.string().uuid();
const createSchema = z.object({
  name: z.string().min(3).max(120),
  slug: z.string().min(3).max(100).optional(),
  description: z.string().max(2000).default(""),
  priceCents: z.number().int().positive(),
  inventory: z.number().int().positive().max(1_000_000),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().nullable().default(null),
  purchaseLimit: z.literal(1).default(1),
}).refine((data) => !data.endsAt || data.endsAt > data.startsAt, {
  message: "endsAt must be after startsAt",
  path: ["endsAt"],
});

export const dropRouter = Router();

dropRouter.get("/", async (req, res) => {
  const query = z.object({
    limit: z.coerce.number().int().positive().max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  }).parse(req.query);
  res.json({ items: await listDrops(query.limit, query.offset) });
});

dropRouter.get("/:id", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const drop = await getDropById(id);
  if (!drop) throw notFound("DROP_NOT_FOUND", "Drop not found");
  res.json({ drop });
});

dropRouter.post("/", authenticate, requireRole("SELLER", "ADMIN"), async (req, res) => {
  const input = createSchema.parse(req.body);
  const drop = await createDrop({ ...input, sellerId: req.user!.id });
  res.status(201).json({ drop });
});

dropRouter.post("/:id/publish", authenticate, requireRole("SELLER", "ADMIN"), async (req, res) => {
  const dropId = uuid.parse(req.params.id);
  const drop = await publishDrop({ dropId, actorId: req.user!.id, role: req.user!.role });
  res.json({ drop });
});
