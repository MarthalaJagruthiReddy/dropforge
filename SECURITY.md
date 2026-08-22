# Security

## Reporting

For a real public fork/deployment, configure a private vulnerability-reporting channel in GitHub Security settings rather than opening sensitive findings as public issues.

## Included controls

- bcrypt password hashing;
- short-lived JWT access tokens;
- opaque refresh tokens stored as hashes and rotated on use;
- role-based authorization;
- parameterized SQL;
- Zod request validation;
- Helmet security headers;
- request body size limits;
- Redis-backed reservation rate limiting;
- idempotency keys for payment state transitions;
- secrets supplied through environment variables.

## Deployment checklist

Before exposing DropForge publicly, use TLS, a managed secrets service, restrictive CORS, managed PostgreSQL/Redis networking, backups, alerting, dependency scanning, production payment/webhook verification, and a real notification provider.

The default `.env.example` values are for local development only.
