---
name: hospital-domain
description: Translate approved clinical and operational workflows into auditable behavior. Use for scheduling, medical records, prescriptions, lab, stock, billing, wards, theatre, emergency and reports.
---

# Hospital Management Domain Engineering

## Purpose

Translate approved clinical and operational workflows into auditable behavior.

## When to use

Use for scheduling, medical records, prescriptions, lab, stock, billing, wards, theatre, emergency and reports.

## Development procedure

Read the matching blueprint module and role policy. Map actors, records, states and transitions, authorization, audit events, workflow handoffs and atomic writes. Escalate undefined clinical policy.

## Rules

Preserve signed notes through amendments, verify results before release, require signed prescriptions before dispensing, protect active allocations, and link refunds to originals.

## Security requirements

Use minimum necessary fields and assigned care scope. Keep signing, prescribing and acuity decisions with authorized staff.

## Common mistakes

Avoid generic editing of signed history, automatic triage, duplicate dispensing or payment, and cross-patient reporting leakage.

## Testing requirements

Use synthetic actor and workflow cases to verify allowed and denied transitions, concurrent allocation, stock limits and reconciled totals as applicable.

## Completion criteria

The approved workflow, owner, permissions, data history and acceptance evidence agree.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
