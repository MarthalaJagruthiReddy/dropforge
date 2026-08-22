import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../auth/auth.middleware.js";
import { reservationRateLimit } from "../../middleware/reservation-rate-limit.js";
import { cancelReservation, getReservation, reserveDrop } from "./reservation.service.js";

const uuid = z.string().uuid();
export const reservationRouter = Router();

reservationRouter.post("/drops/:dropId", authenticate, reservationRateLimit, async (req, res) => {
  const dropId = uuid.parse(req.params.dropId);
  const reservation = await reserveDrop({ dropId, userId: req.user!.id });
  res.status(201).json({ reservation });
});

reservationRouter.get("/:reservationId", authenticate, async (req, res) => {
  const reservationId = uuid.parse(req.params.reservationId);
  const reservation = await getReservation({ reservationId, userId: req.user!.id });
  res.json({ reservation });
});

reservationRouter.post("/:reservationId/cancel", authenticate, async (req, res) => {
  const reservationId = uuid.parse(req.params.reservationId);
  const reservation = await cancelReservation({ reservationId, userId: req.user!.id });
  res.json({ reservation });
});
