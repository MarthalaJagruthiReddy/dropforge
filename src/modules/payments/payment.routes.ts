import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../auth/auth.middleware.js";
import { badRequest } from "../../shared/errors.js";
import { confirmReservationPayment } from "./payment.service.js";

const uuid = z.string().uuid();
export const paymentRouter = Router();

paymentRouter.post("/reservations/:reservationId/confirm", authenticate, async (req, res) => {
  const reservationId = uuid.parse(req.params.reservationId);
  const key = req.header("idempotency-key");
  if (!key) throw badRequest("IDEMPOTENCY_KEY_REQUIRED", "idempotency-key header is required");
  z.string().min(8).max(200).parse(key);

  const payment = await confirmReservationPayment({
    reservationId,
    userId: req.user!.id,
    idempotencyKey: key,
  });
  res.json({ payment });
});
