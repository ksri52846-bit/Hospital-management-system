---
name: authentication-jwt
description: Implement credentials, JWT validation, refresh rotation and revocation. Use for login, reset, refresh, logout, key rotation, or session checks.
---

# Authentication and JWT Security

## Purpose

Implement credentials, JWT validation, refresh rotation and revocation.

## When to use

Use for login, reset, refresh, logout, key rotation, or session checks.

## Development procedure

Trace token issue, storage, validation, rotation, replay and revocation. Centralize verification. Rotate refresh secrets atomically under the approved concurrent-refresh policy.

## Rules

Use calibrated bcrypt and address its input limit. Keep short-lived access JWTs in memory. Hash expiring, single-use reset secrets and server-side refresh credentials.

## Security requirements

Allowlist algorithms and verify signature, issuer, audience, expiry and session binding. Use secure cookies, CSRF protection, TLS, generic responses, and rate limits.

## Common mistakes

Avoid trusting decoded claims, browser storage persistence, parallel valid refresh successors, and letting revoked sessions survive until JWT expiry.

## Testing requirements

Test invalid claims, expiry, refresh races and replay, logout, reset reuse, and disabled or changed-role accounts.

## Completion criteria

Legitimate users can authenticate and revoked or invalid sessions cannot access protected routes.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
