# Testing DropForge

DropForge treats correctness and performance as separate questions.

## 1. Unit tests

```bash
npm test
```

These verify pure domain behavior such as drop sale-window policy and slug generation.

## 2. Integration tests

Start the isolated test database:

```bash
docker compose --profile test up -d postgres-test redis
npm run test:integration
```

The integration suite refuses to run unless `NODE_ENV=test` and the database URL contains `test`, reducing the chance of truncating a development database.

The suite proves:

- concurrent attempts cannot oversell;
- expiration restores exactly one unit even if replayed;
- payment confirmation is idempotent;
- register/login works through Express + PostgreSQL.

## 3. Load tests with k6

Install k6 separately, run the API, and generate a dedicated load dataset:

```bash
npm run seed:load -- 10000 100
```

This creates 10,000 buyer rows, a published drop with 100 units, and local JWT files ignored by Git.

### Exact flash-sale attempts

```bash
VUS=1000 ATTEMPTS=10000 k6 run load-tests/flash-sale.js
```

For a much sharper local burst, raise `VUS` carefully. Your load generator can become the bottleneck before the server does.

After the run, verify the invariant directly:

```sql
SELECT total, available, reserved, sold
FROM drop_inventory
WHERE drop_id = '<id from load-tests/config.json>';

SELECT status, COUNT(*)
FROM reservations
WHERE drop_id = '<id>'
GROUP BY status;
```

With inventory 100 and no payments, the important result is at most 100 active reservations and never negative inventory.

### Read spike

```bash
PEAK_VUS=2000 k6 run load-tests/spike.js
```

This exercises cached drop reads while traffic ramps quickly.

## What to measure

Do not put unmeasured scale claims on a resume. Record:

- request rate;
- p50 / p95 / p99 latency;
- HTTP error rate;
- successful reservation count;
- PostgreSQL connection usage and query latency;
- Redis latency;
- Node CPU, memory, and event-loop lag;
- worker queue depth.

Then change one bottleneck at a time and rerun the same scenario.
