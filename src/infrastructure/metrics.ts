import client from "prom-client";

client.collectDefaultMetrics({ prefix: "dropforge_" });

export const register = client.register;

export const httpDuration = new client.Histogram({
  name: "dropforge_http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});

export const reservationAttempts = new client.Counter({
  name: "dropforge_reservation_attempts_total",
  help: "Reservation attempts grouped by outcome",
  labelNames: ["outcome"] as const,
});

export const paymentConfirmations = new client.Counter({
  name: "dropforge_payment_confirmations_total",
  help: "Payment confirmations grouped by outcome",
  labelNames: ["outcome"] as const,
});
