# API Reference

Base URL: `http://localhost:3000/api/v1`

## Authentication

### `POST /auth/register`

```json
{
  "email": "buyer@example.com",
  "password": "Password123!",
  "displayName": "Buyer"
}
```

### `POST /auth/login`

Returns an access token and opaque refresh token.

### `POST /auth/refresh`

```json
{ "refreshToken": "..." }
```

Refresh tokens rotate on every successful use.

### `POST /auth/logout`

Revokes the supplied refresh token.

### `GET /auth/me`

Requires `Authorization: Bearer <access-token>`.

## Drops

### `GET /drops`
### `GET /drops/:id`
### `POST /drops`

Seller/Admin only.

```json
{
  "name": "Founder Sneaker",
  "description": "Limited release",
  "priceCents": 24900,
  "inventory": 100,
  "startsAt": "2026-08-22T18:00:00.000Z",
  "endsAt": "2026-08-22T20:00:00.000Z",
  "purchaseLimit": 1
}
```

`purchaseLimit` is intentionally fixed to `1` in v1.

### `POST /drops/:id/publish`

Seller owner/Admin only.

## Reservations

### `POST /reservations/drops/:dropId`

Buyer access token required. This is the concurrency-critical endpoint.

### `GET /reservations/:reservationId`
### `POST /reservations/:reservationId/cancel`

## Demo payment boundary

### `POST /payments/reservations/:reservationId/confirm`

Requires:

```text
Authorization: Bearer <token>
idempotency-key: <unique-request-key>
```

This route intentionally simulates the successful-payment boundary so the repository is runnable without external payment credentials. Replace it with a Stripe/Adyen/etc. adapter for a real deployment; keep the idempotency layer and transaction semantics.

## Orders

### `GET /orders`
### `GET /orders/:id`

Returns orders owned by the authenticated buyer.

## Operations

### `GET /health/live`
### `GET /health/ready`
### `GET /health/metrics`
