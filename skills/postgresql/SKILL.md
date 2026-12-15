---
name: postgresql
description: Design migrations, scoped queries and concurrency controls. Use for approved schema, index, migration, repository or transaction changes.
---

# PostgreSQL Database Engineering

## Purpose

Design migrations, scoped queries and concurrency controls.

## When to use

Use for approved schema, index, migration, repository or transaction changes.

## Development procedure

Read the data dictionary and current migrations. Derive constraints from approved invariants. Review locks, upgrade order, backfill and recovery before applying changes to isolated databases.

## Rules

Use UUIDs, foreign keys, exact money and explicit time handling. Use scoped indexes, one transaction client, and deterministic lock order.

## Security requirements

Parameterize values and allowlist identifiers. Separate runtime and migration privileges. Use synthetic data.

## Common mistakes

Avoid check-then-insert across independent connections, unsafe migration shortcuts and floating-point currency.

## Testing requirements

Verify clean and upgrade migrations, recovery, query plans where material, and real concurrent tests for active slots or beds.

## Completion criteria

The approved change preserves records and proves affected invariants under concurrent access.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
