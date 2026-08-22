# Load Test Results

Use this file to record **measured** results. Do not replace placeholders until a run has actually completed.

## Environment

| Item | Value |
|---|---|
| Date | TODO |
| Git commit | TODO |
| API instances | TODO |
| Node version | TODO |
| API CPU / memory | TODO |
| PostgreSQL | TODO |
| Redis | TODO |
| Load-generator machine | TODO |
| Network topology | TODO |

## Scenario

```text
Command: VUS=____ ATTEMPTS=____ k6 run load-tests/flash-sale.js
Starting inventory: ____
Reservation TTL: ____ seconds
```

## Results

| Metric | Result |
|---|---:|
| Attempts | TODO |
| Successful reservations | TODO |
| Oversold units | TODO |
| Requests/sec | TODO |
| p50 latency | TODO |
| p95 latency | TODO |
| p99 latency | TODO |
| Unexpected HTTP failure rate | TODO |
| Peak API CPU | TODO |
| Peak API memory | TODO |
| Peak DB connections | TODO |

## Database invariant check

Paste the output of:

```bash
npm run verify:load
```

```text
TODO
```

## Bottleneck / observation

TODO

## Change made

TODO

## Rerun result

TODO

This before/after section is the best source for an honest, measurable resume bullet.
