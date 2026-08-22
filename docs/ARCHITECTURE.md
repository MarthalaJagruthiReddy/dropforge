# DropForge Architecture

## Goal

DropForge models a limited-release commerce backend where far more buyers may attempt to reserve inventory than there are units available. The core correctness requirement is **zero overselling**.

## Runtime components

```text
Client / k6
    |
    v
Express API -----------------------> Redis
    |                                 | cache + rate limit
    |
    v
PostgreSQL
    |  users, drops, inventory,
    |  reservations, orders,
    |  idempotency, audit, outbox
    |
    v
Transactional outbox
    |
    v
BullMQ dispatcher ---> Redis queues ---> Worker
                                      | expiry jobs
                                      | notification adapter
                                      v
                                  PostgreSQL
```

## Why PostgreSQL is the source of truth

Inventory correctness is enforced in PostgreSQL, not in process memory and not by a Node.js mutex. Multiple API processes may run at the same time, so an in-memory lock would protect only one process.

Reservation uses an atomic statement:

```sql
UPDATE drop_inventory
SET available = available - 1,
    reserved = reserved + 1
WHERE drop_id = $1
  AND available > 0
RETURNING available;
```

Only transactions that successfully update a row may create a reservation. PostgreSQL serializes conflicting row updates, so the database is the concurrency boundary.

The table also has the invariant:

```text
available + reserved + sold = total
```

and all counters must be non-negative.

## Reservation lifecycle

```text
available
   |
   | reserve
   v
RESERVED -------- payment --------> COMPLETED / sold
   |
   | cancel or timeout
   v
CANCELLED / EXPIRED
   |
   +-------------------------------> inventory returned
```

A partial unique index prevents the same buyer from holding an active or completed reservation for the same drop. DropForge v1 intentionally supports one unit per buyer; the API and database both enforce `purchaseLimit = 1`.

## Transactional outbox

The API never assumes a PostgreSQL commit and a Redis publish are one atomic operation. A reservation inserts an `outbox_events` row in the same database transaction. The worker later publishes the delayed BullMQ job and marks the outbox record processed.

If Redis is unavailable after the reservation commits, the event remains in PostgreSQL and is retried. If the dispatcher crashes after publishing but before marking the row processed, BullMQ job IDs and idempotent reservation expiration make replay safe.

## Idempotent payment confirmation

The demo payment-confirmation boundary requires an `idempotency-key` header. A key is scoped to the authenticated user and stores a hash of the logical request plus the completed response. Replaying the same key returns the same order; reusing it for a different request is rejected.

In a production integration, the `confirm` route would be replaced by a real payment provider/webhook adapter while retaining the same idempotency and state-transition layer.

## Redis failure behavior

Redis is used for cache, rate limiting, and BullMQ—not as the inventory source of truth. Cache failures fall back to PostgreSQL. Rate limiting is configurable as fail-open for local/demo operation. Outbox events remain durable until Redis returns.

## Horizontal scaling

The API is stateless except for external dependencies, so multiple Express instances can run behind a load balancer. Correctness remains in PostgreSQL. Worker concurrency is independently configurable.

Scaling should be measured rather than assumed. Use the included k6 scenarios to discover saturation points in the API, PostgreSQL pool, Redis, and load generator.
