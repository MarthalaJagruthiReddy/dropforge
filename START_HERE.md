# Start Here

This repository is ready to open in VS Code.

## Fastest local setup

```bash
cp .env.example .env
npm install
docker compose up -d postgres redis
npm run db:migrate
npm run db:seed
npm run dev:all
```

Then open:

```text
http://localhost:3000/health/ready
```

Expected status is `ready` with PostgreSQL and Redis reported as `up`.

## Click-through demo

Import this file into Postman:

```text
postman/DropForge.postman_collection.json
```

Run requests 1 through 9 in order. The collection logs in the seeded seller and buyer, creates/publishes a drop, reserves one unit, confirms the demo payment idempotently, exposes metrics, and reads the buyer order.

## Prove concurrency correctness

```bash
docker compose --profile test up -d postgres-test redis
npm run test:integration
```

The integration suite includes many buyers concurrently competing for fewer units and asserts that the successful reservation count equals inventory exactly.

## Generate a larger flash sale

With the normal API and worker running:

```bash
npm run seed:load -- 10000 100
VUS=1000 ATTEMPTS=10000 k6 run load-tests/flash-sale.js
npm run verify:load
```

Raise `VUS` gradually if you want a sharper burst. Do not publish a scale claim until you have recorded the actual result on your machine/deployment.

## Before pushing to GitHub

`npm install` creates `package-lock.json` on your machine. Commit it with the repository for reproducible installs:

```bash
git init
git add .
git commit -m "Build DropForge high-concurrency backend"
```

Never commit `.env` or `load-tests/tokens.json`.
