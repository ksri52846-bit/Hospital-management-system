---
name: rbac-permissions
description: Enforce action, object and field policies for hospital roles. Use for role assignments, protected routes, reports, exports, downloads and nested objects.
---

# RBAC and Permission Management

## Purpose

Enforce action, object and field policies for hospital roles.

## When to use

Use for role assignments, protected routes, reports, exports, downloads and nested objects.

## Development procedure

Map each action to permission, resource relationship, and field visibility. Derive grants from server identity and constrain repository queries. Update policy and tests together.

## Rules

Deny by default. Scope patients to their own released records and staff to approved assigned work. Protect the last Super Admin under concurrent edits.

## Security requirements

Apply the same scope to rows, totals, writes and attachments. Audit grant changes and revoke affected sessions. Break-glass requires a separate design.

## Common mistakes

Avoid administrator blanket clinical access, UI-only checks, UUID secrecy, and trusting a nested ID without its parent relationship.

## Testing requirements

Check own versus cross-patient access, unrelated staff, nested IDs, list totals, field redaction, stale grants and self-escalation.

## Completion criteria

Every affected entry point enforces the approved role, object and field policy.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
