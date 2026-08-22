# Contributing

1. Create a branch from `main`.
2. Run `npm run typecheck`, `npm test`, and `npm run test:integration` before opening a PR.
3. Keep database state transitions transactional and preserve the inventory invariant.
4. Add a regression test for any concurrency, idempotency, or retry bug.
5. Never commit `.env`, load-test tokens, or production credentials.
