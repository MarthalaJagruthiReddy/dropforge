import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { dropRouter } from "./modules/drops/drop.routes.js";
import { paymentRouter } from "./modules/payments/payment.routes.js";
import { orderRouter } from "./modules/orders/order.routes.js";
import { reservationRouter } from "./modules/reservations/reservation.routes.js";
import { healthRouter } from "./routes/health.routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(requestContext);

  app.use("/health", healthRouter);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/drops", dropRouter);
  app.use("/api/v1/reservations", reservationRouter);
  app.use("/api/v1/payments", paymentRouter);
  app.use("/api/v1/orders", orderRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
