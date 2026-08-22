# DropForge

**High-Concurrency Flash-Sale Backend**

Node.js • Express.js • TypeScript • PostgreSQL • Redis • BullMQ • Docker • Vitest • k6

DropForge is a production-oriented backend for **limited-inventory product drops**, where many buyers can compete for a small amount of inventory at the same time.

The core engineering problem is simple to describe but difficult to implement correctly:

> If 1,000 buyers attempt to reserve 100 items concurrently, the system must create at most 100 reservations — never 101.

DropForge is designed around that problem and demonstrates concurrency control, transactional consistency, idempotency, background processing, caching, rate limiting, observability, automated testing, and measured load testing.

---

## Why this project exists

A naive inventory system can easily oversell.

For example:

```text
Inventory = 1

Buyer A reads: 1 available
Buyer B reads: 1 available

Buyer A reserves
Buyer B reserves

Result:
2 reservations for 1 item ❌
```

DropForge moves the inventory decision into PostgreSQL using an atomic conditional update inside a transaction.

The system is designed around several important invariants:

```text
available >= 0
reserved  >= 0
sold      >= 0

available + reserved + sold = total
```

These invariants are enforced both by application logic and PostgreSQL constraints.

---

## Engineering Highlights

* Concurrency-safe inventory reservation using atomic PostgreSQL operations
* Zero-oversell database invariants
* Transactions for reservation and inventory state changes
* One active reservation per buyer per drop
* Reservation expiration with exactly-once inventory restoration
* Redis-backed rate limiting
* Redis caching for drop reads
* BullMQ background workers
* Transactional outbox for reliable asynchronous event publishing
* Idempotent payment confirmation
* Idempotent background processing
* JWT access tokens
* Opaque refresh tokens stored as hashes
* Refresh-token rotation and revocation
* Role-based authorization
* Structured Pino logging
* Request correlation IDs
* Prometheus-compatible metrics
* Liveness and readiness endpoints
* Unit tests
* Integration tests
* Concurrency regression tests
* k6 load tests
* Dockerized local infrastructure
* GitHub Actions CI

---

# Architecture

```text
                         Clients
                    Browser / Postman / k6
                              |
                              v
                     +------------------+
                     |   Express API    |
                     |   TypeScript     |
                     +---------+--------+
                               |
              +----------------+----------------+
              |                                 |
              v                                 v
      +---------------+                  +-------------+
      |  PostgreSQL   |                  |    Redis    |
      | Source of     |                  | Cache       |
      | truth         |                  | Rate limit  |
      +-------+-------+                  +------+------+
              |                                 |
              | Transactional                   | BullMQ
              | Outbox                          |
              v                                 v
        +---------------------------------------------+
        |             Background Worker               |
        |                                             |
        |  Reservation expiry                         |
        |  Outbox event dispatch                      |
        |  Retryable asynchronous processing          |
        +---------------------------------------------+
```

PostgreSQL remains the source of truth for inventory.

Redis is used only where fast, temporary state is appropriate. Inventory correctness does not depend on Redis being perfectly available.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for more detail.

---

# Concurrency-Safe Inventory

The critical inventory operation is performed atomically by PostgreSQL:

```sql
UPDATE drop_inventory
SET
    available = available - 1,
    reserved = reserved + 1
WHERE drop_id = $1
  AND available > 0
RETURNING available;
```

Only a transaction that actually updates the inventory row is allowed to create a reservation.

This avoids the unsafe pattern:

```text
SELECT inventory
      |
      v
Check inventory in Node.js
      |
      v
UPDATE inventory
```

because multiple Node.js requests can observe the same stale inventory value before any of them finish writing.

The inventory update and reservation creation are executed within the same database transaction.

If reservation creation fails, the inventory mutation is rolled back as well.

---

# Database Invariants

DropForge maintains:

```text
available + reserved + sold = total
```

and prevents:

```text
available < 0
reserved  < 0
sold      < 0
```

This is enforced at the database layer so application bugs cannot silently corrupt inventory counters.

---

# Reservation Lifecycle

A reservation moves through a controlled lifecycle:

```text
AVAILABLE INVENTORY
        |
        | reserve
        v
    RESERVED
        |
        +-------------------+
        |                   |
        | payment           | timeout / cancel
        v                   v
      SOLD               AVAILABLE
```

Reservations automatically expire after a configured TTL.

Expiration is designed to be idempotent:

```text
Inventory = 0
Reservation expires

First expiry execution:
0 -> 1

Duplicate expiry execution:
1 -> 1

Not:
1 -> 2
```

A retried background job therefore cannot accidentally create inventory.

---

# Transactional Outbox

A common distributed-systems failure can occur if an application performs:

```text
1. Commit PostgreSQL transaction
2. Publish Redis/BullMQ job
```

and Redis becomes unavailable between those operations.

The database change succeeds, but the event is lost.

DropForge instead records an **outbox event inside the same PostgreSQL transaction** as the business operation.

```text
Business transaction
        |
        +-- inventory update
        |
        +-- reservation
        |
        +-- outbox event
        |
        v
      COMMIT
```

The background worker later dispatches pending outbox events.

This means temporary Redis failure does not cause a committed reservation event to disappear.

---

# Idempotent Payment Processing

Payment confirmation accepts an idempotency key.

If the same logical request is submitted multiple times:

```text
Request #1 -> creates order

Request #2 -> returns original result

Request #3 -> returns original result
```

The system does not create multiple orders or move inventory multiple times.

The current project models the payment-confirmation boundary but does not connect to a real external payment provider.

---

# Authentication and Authorization

DropForge includes:

* user registration
* login
* short-lived access tokens
* refresh tokens
* refresh-token rotation
* server-side refresh-token revocation
* logout
* BUYER role
* SELLER role
* ADMIN role

Refresh tokens are opaque random values.

Only their hashes are stored in PostgreSQL.

---

# Verified Automated Tests

The project has been tested locally with:

```text
TypeScript typecheck      PASS

Production build          PASS

Unit tests                4 / 4 PASS

Integration tests         4 / 4 PASS
```

The integration suite verifies:

```text
✓ concurrent reservations never oversell

✓ 250 competing buyers racing for 50 units
  result in exactly 50 successful reservations

✓ reservation expiration restores inventory exactly once

✓ duplicate payment confirmation creates only one order

✓ registration and login work through the Express HTTP API
```

Run them with:

```bash
npm run typecheck
npm test
npm run test:integration
npm run build
```

---

# Verified Local Load Test

A real k6 load test was executed against the running application.

The API, PostgreSQL, Redis, BullMQ worker, and k6 load generator were running on the same local Windows development machine.

## Scenario

| Metric                      |   Result |
| --------------------------- | -------: |
| Concurrent virtual users    |       50 |
| Reservation attempts        |      100 |
| Starting inventory          |       10 |
| Successful reservations     |       10 |
| Oversold units              |    **0** |
| Valid reservation responses | **100%** |
| Unexpected HTTP failures    |   **0%** |

## Performance

| Metric                |        Result |
| --------------------- | ------------: |
| Average latency       |     213.42 ms |
| p90 latency           |     382.35 ms |
| p95 latency           | **411.77 ms** |
| Maximum latency       |     440.73 ms |
| Observed request rate |    ~210 req/s |

The configured p95 threshold was:

```text
p95 < 1000 ms
```

Result:

```text
411.77 ms ✅
```

---

## Post-Load Database Verification

After the load test, the database contained:

```text
Total inventory:      10
Available:             0
Reserved:             10
Sold:                  0
```

The independent invariant verifier returned:

```text
PASS - inventory sum equals total
PASS - no negative inventory
PASS - active/completed reservations do not exceed total
PASS - sold count equals order count
```

This result demonstrates correctness under the measured local workload.

It is **not a claim that the system can support a specific production-scale traffic level**.

Larger benchmarks should be executed from dedicated load generators against a deployed environment so the developer laptop does not become the bottleneck.

---

# Technology Stack

| Area              | Technology                  |
| ----------------- | --------------------------- |
| Runtime           | Node.js                     |
| Language          | TypeScript                  |
| HTTP framework    | Express.js 5                |
| Validation        | Zod                         |
| Database          | PostgreSQL                  |
| PostgreSQL client | `pg`                        |
| Cache             | Redis                       |
| Queue             | BullMQ                      |
| Redis client      | ioredis                     |
| Authentication    | JWT + opaque refresh tokens |
| Password hashing  | bcrypt                      |
| Logging           | Pino                        |
| Metrics           | prom-client                 |
| Unit testing      | Vitest                      |
| API testing       | Supertest                   |
| Load testing      | k6                          |
| Containers        | Docker / Docker Compose     |
| CI                | GitHub Actions              |

---

# Local Development

## Prerequisites

Install:

* Node.js 24 LTS
* npm
* Docker Desktop
* Git
* k6 — optional, required only for load testing

The repository declares:

```text
Node >=24 <25
```

---

## Clone

```bash
git clone YOUR_REPOSITORY_URL
cd dropforge
```

---

## Install dependencies

```bash
npm install
```

---

## Create environment files

### Windows PowerShell

```powershell
Copy-Item .env.example .env
Copy-Item .env.test.example .env.test
```

### macOS / Linux

```bash
cp .env.example .env
cp .env.test.example .env.test
```

---

# Local Ports

The repository uses:

```text
Express API             3000
PostgreSQL development  5433
PostgreSQL test         5434
Redis                   6379
```

The development PostgreSQL host port intentionally differs from the default PostgreSQL port so DropForge can coexist with a locally installed PostgreSQL server.

Inside Docker, PostgreSQL still uses its standard port:

```text
5432
```

---

# Start PostgreSQL and Redis

```bash
docker compose up -d postgres redis
```

Check:

```bash
docker compose ps
```

Both services should become healthy.

---

# Run Database Migrations

```bash
npm run db:migrate
```

---

# Seed Demo Data

```bash
npm run db:seed
```

Seeded accounts:

```text
SELLER
seller@dropforge.dev
Password123!

BUYER
buyer@dropforge.dev
Password123!

ADMIN
admin@dropforge.dev
Password123!
```

---

# Start DropForge

```bash
npm run dev:all
```

This starts:

```text
Express API
+
BullMQ worker
```

The API listens on:

```text
http://localhost:3000
```

---

# Health Check

Open:

```text
http://localhost:3000/health/ready
```

Expected response:

```json
{
  "status": "ready",
  "dependencies": {
    "database": "up",
    "redis": "up"
  }
}
```

---

# Main Product Flow

A typical DropForge workflow is:

```text
Seller
   |
   v
Create Drop
   |
   v
Publish Drop
   |
   v
Buyers enter
   |
   v
Concurrent reservation attempts
   |
   +------------+
   |            |
success      sold out
   |
   v
Temporary reservation
   |
   +----------------+
   |                |
payment           expiry
   |                |
   v                v
Order created    inventory returned
```

Example API sequence:

```text
POST /api/v1/auth/login

POST /api/v1/drops

POST /api/v1/drops/:id/publish

POST /api/v1/reservations/drops/:dropId

POST /api/v1/payments/reservations/:reservationId/confirm

GET /api/v1/orders
```

See [`docs/API.md`](docs/API.md) for the complete API documentation.

A Postman collection is also included:

```text
postman/DropForge.postman_collection.json
```

---

# Testing

## Unit Tests

```bash
npm test
```

---

## Integration and Concurrency Tests

Start the isolated test PostgreSQL instance:

```bash
docker compose --profile test up -d postgres-test
```

Then:

```bash
npm run test:integration
```

The test suite refuses to run unless:

```text
NODE_ENV=test
```

and the configured database name contains:

```text
test
```

This prevents integration tests from accidentally truncating development data.

---

# Load Testing

Install k6 and make sure the API is running.

Create a dedicated load-test drop:

```bash
npm run seed:load -- 100 10
```

This creates:

```text
100 load-test buyers
10 inventory units
```

Run:

```bash
k6 run -e VUS=50 -e ATTEMPTS=100 load-tests/flash-sale.js
```

Then verify PostgreSQL:

```bash
npm run verify:load
```

The verifier checks:

```text
✓ available + reserved + sold = total

✓ inventory counters are never negative

✓ active/completed reservations do not exceed inventory

✓ sold inventory equals order count
```

---

## Larger Tests

A larger scenario can be generated with:

```bash
npm run seed:load -- 1000 100
```

and:

```bash
k6 run -e VUS=100 -e ATTEMPTS=1000 load-tests/flash-sale.js
```

Increase concurrency gradually.

The machine generating load should also be monitored because the load generator itself can become the bottleneck.

A sold-out response such as:

```text
409 Conflict
```

is an expected business result during a flash sale and is not treated as an unexpected server failure by the k6 scenario.

---

# Useful Commands

| Command                       | Purpose                                    |
| ----------------------------- | ------------------------------------------ |
| `npm run dev`                 | Start Express API in watch mode            |
| `npm run worker:dev`          | Start BullMQ worker in watch mode          |
| `npm run dev:all`             | Start API and worker                       |
| `npm run db:migrate`          | Apply development migrations               |
| `npm run db:seed`             | Insert demo data                           |
| `npm run typecheck`           | Run TypeScript type checking               |
| `npm test`                    | Run unit tests                             |
| `npm run test:integration`    | Run integration/concurrency tests          |
| `npm run build`               | Build production JavaScript                |
| `npm run seed:load -- 100 10` | Create load-test users/drop                |
| `npm run verify:load`         | Verify database invariants after load test |

---

# Operational Endpoints

```text
GET /health/live
GET /health/ready
GET /health/metrics
```

Metrics include HTTP request duration and application-level reservation/payment outcomes together with Node.js process metrics.

---

# Security Measures

The project includes:

* bcrypt password hashing
* JWT access-token validation
* hashed opaque refresh tokens
* refresh-token rotation
* refresh-token revocation
* role-based authorization
* Helmet security headers
* Zod request validation
* Redis-backed rate limiting
* parameterized SQL queries
* configurable CORS
* request-body limits
* environment-based secrets
* `.env` exclusion from Git
* generated load-test credential exclusion from Git

A real public production deployment should additionally use:

* TLS
* managed secret storage
* managed PostgreSQL
* managed Redis
* automated backups
* production alerting
* stricter network policies
* external payment-provider verification
* production email/notification infrastructure

---

# CI

GitHub Actions runs automated checks for the repository.

The pipeline validates:

```text
TypeScript typecheck
        |
        v
Unit tests
        |
        v
Integration tests
        |
        v
Production build
```

A failing verification step prevents the CI workflow from reporting success.

---

# Project Structure

```text
dropforge/
|
+-- src/
|   |
|   +-- config/
|   |
|   +-- infrastructure/
|   |   +-- database
|   |   +-- Redis
|   |   +-- BullMQ
|   |   +-- transactional outbox
|   |   +-- metrics
|   |
|   +-- middleware/
|   |
|   +-- modules/
|   |   +-- auth/
|   |   +-- drops/
|   |   +-- reservations/
|   |   +-- payments/
|   |   +-- orders/
|   |
|   +-- routes/
|   +-- shared/
|   +-- server.ts
|   +-- worker.ts
|
+-- migrations/
|
+-- scripts/
|   +-- migrate.ts
|   +-- seed.ts
|   +-- seed-load.ts
|   +-- verify-load.ts
|
+-- tests/
|   +-- unit/
|   +-- integration/
|
+-- load-tests/
|   +-- flash-sale.js
|   +-- spike.js
|
+-- docs/
|   +-- API.md
|   +-- ARCHITECTURE.md
|   +-- TESTING.md
|   +-- LOAD_TEST_RESULTS.md
|
+-- postman/
|
+-- .github/workflows/
|
+-- Dockerfile
+-- docker-compose.yml
+-- package.json
+-- tsconfig.json
+-- README.md
```

---

# Current Scope

DropForge currently demonstrates the backend and infrastructure concerns of a limited-release commerce system.

The current version intentionally does **not** claim:

* millions of production users
* globally distributed deployment
* Kubernetes-scale orchestration
* a real payment-provider integration
* production SLA guarantees

Performance claims in this repository are limited to workloads that were actually executed and measured.

---

# Roadmap

Potential next stages include:

* AWS deployment
* managed PostgreSQL
* managed Redis
* CI/CD deployment pipeline
* dedicated cloud load testing
* Grafana dashboards
* OpenTelemetry distributed tracing
* external payment-provider integration
* bot/fraud detection
* virtual waiting room
* horizontal API scaling
* larger reproducible benchmark reports

---

# License

See [`LICENSE`](LICENSE).

---

## Engineering Principle

DropForge follows one rule throughout the project:

> **Correctness first, then measure, then optimize.**

A system that responds quickly but oversells inventory is not a successful flash-sale backend.
