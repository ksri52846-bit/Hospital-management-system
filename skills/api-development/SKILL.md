---
name: api-development
description: Maintain stable CarePlus REST contracts and consistent input validation. Use for endpoint, response field, filter, action payload, or API-client changes.
---

# API Development and Validation

## Purpose

Maintain stable CarePlus REST contracts and consistent input validation.

## When to use

Use for endpoint, response field, filter, action payload, or API-client changes.

## Development procedure

Read the approved contract and trace callers. Identify method, path, input, output, status, scope and transitions. Update affected clients and documentation with approved changes.

## Rules

Keep /api/v1 envelopes, pagination limits, safe errors and version checks. For payments, bind idempotency to the authorized scope and original request.

## Security requirements

Validate external inputs on the server. Allowlist fields and actions. Scope records and totals and prevent mass assignment of server-owned values.

## Common mistakes

Avoid inventing routes, returning bodies for 204, treating 409 as success, and broadening a query when filters are malformed.

## Testing requirements

Verify normal responses, invalid input, denial, pagination, stale conflict, and payment replay with same and different input where relevant.

## Completion criteria

The documented contract and affected callers agree, and validation and authorization checks pass.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
