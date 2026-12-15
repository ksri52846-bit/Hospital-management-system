---
name: react-frontend
description: Build React pages, forms and role-aware workflows. Use for patient, appointment, ward or report screens and shared UI changes.
---

# React Frontend Development

## Purpose

Build React pages, forms and role-aware workflows.

## When to use

Use for patient, appointment, ward or report screens and shared UI changes.

## Development procedure

Trace the page through its domain adapter and shared client. Reuse existing form and table primitives. Model loading, empty, error, stale conflict and success states.

## Rules

Keep state local where practical. Cancel or disregard stale requests when patient context changes. Use server-returned versions and totals and provide keyboard access, focus restoration and associated errors.

## Security requirements

Keep tokens in memory. Clear patient state on logout or scope change. Render clinical notes as text. UI guards support navigation and server checks enforce access.

## Common mistakes

Avoid duplicate clients, residual data from a previous patient, optimistic clinical state, and blind mutation retries.

## Testing requirements

Verify responsive and keyboard use, server field errors, protected navigation, and a booking conflict that refreshes availability.

## Completion criteria

The affected page uses the approved API and its normal and denied paths work with synthetic data.

See [Agent rules](../../AGENTS.md), [Strict constraints](../../CONSTRAINTS.md), and [Security policy](../../SECURITY.md).
