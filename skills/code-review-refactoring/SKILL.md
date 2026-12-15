---
name: code-review-refactoring
description: Review CarePlus changes and improve maintainability while preserving behavior. Use for reviews, shared helpers, service extraction, and compatibility-sensitive refactors.
---

# Code Review and Refactoring

## Purpose

Review CarePlus changes and improve maintainability while preserving behavior.

## When to use

Use for reviews, shared helpers, service extraction, and compatibility-sensitive refactors.

## Development procedure

Inspect the diff and trace public entry points, consumers, workflow invariants, and persistence before proposing a change. Report findings with severity, location, impact, and evidence.

## Rules

Keep changes focused. Reuse stable primitives and narrow services. Check imports, errors, tests, and migration consumers before changing shared code.

## Security requirements

Preserve authorization, redaction, audit, version and transaction behavior. Check signed amendments and financial reversals remain controlled.

## Common mistakes

Avoid unrelated formatting, speculative classes, silently changing contracts, and deleting developer code without approval.

## Testing requirements

Verify key callers, roles, state transitions, and rollback through existing tests. Run before and after checks when feasible.

## Completion criteria

Review findings are actionable, or changed code retains verified public behavior through normal entry points.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
