---
name: testing-qa
description: Verify business, access and recovery behavior with synthetic data. Use for behavior changes, defect fixes and release verification.
---

# Software Testing and Quality Assurance

## Purpose

Verify business, access and recovery behavior with synthetic data.

## When to use

Use for behavior changes, defect fixes and release verification.

## Development procedure

Inspect existing scripts and fixtures. Map affected invariants to focused service, REST, PostgreSQL and browser checks. Use isolated databases with existing migrations.

## Rules

Use independent database sessions for contention. Assert final persisted state and denied side effects. Record actual commands, results and verification gaps.

## Security requirements

Keep production credentials and patient records out of testing. Verify denied role, object, and field access through normal entry points.

## Common mistakes

Avoid substituting mocks for lock verification, checking only status codes, using timing sleeps as proof of contention, and reporting unrun tests as passed.

## Testing requirements

Cover relevant invalid transitions, rollback, payment replay, booking races, and clinical release gates in addition to approved paths.

## Completion criteria

Executed checks and their outcomes are recorded and required release checks have evidence.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
