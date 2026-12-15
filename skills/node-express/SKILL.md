---
name: node-express
description: Implement Express routes and transaction-safe hospital services. Use for middleware, backend endpoints, service changes, or cross-domain operations.
---

# Node.js and Express Backend Development

## Purpose

Implement Express routes and transaction-safe hospital services.

## When to use

Use for middleware, backend endpoints, service changes, or cross-domain operations.

## Development procedure

Trace route registration, middleware, controller, service, and repository. Use module validators, map HTTP in the controller, and enforce workflow in the service.

## Rules

Use one client across atomic work. Release clients on all paths. Keep remote calls outside locks and use owning services for cross-domain writes.

## Security requirements

Check identity, permission, object scope, and field allowlists. Persist required audit evidence atomically or through a durable event. Redact errors.

## Common mistakes

Avoid SQL in controllers, unscoped repository calls, a second connection inside transfer, and treating failed work as success.

## Testing requirements

Exercise the normal route, denied roles, invalid input, stale versions, and rollback. For ward transfers, test concurrent moves and verify both allocation invariants.

## Completion criteria

Route contracts, scoped access, and database state match the approved behavior after success and failure.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
