---
name: medical-records-laboratory
description: Implement and verify CarePlus encounter notes, amendments, private attachments and laboratory orders and results.
---

# Medical records and laboratory

Read the [module contract](../../docs/modules/MODULE_03.md), [constraints](../../CONSTRAINTS.md), and [security policy](../../SECURITY.md). Use the React, Express, PostgreSQL, RBAC, secure coding and testing skills for the affected layers.

1. Map each route and action to role, permission, relationship, response fields, valid prior state, audit event and transaction. Verify doctor and patient identity through the owning scheduling module and never infer lab or nursing assignment from role membership.
2. Reuse the shared API client, authentication, validation, errors, transactions and audit. Enforce scope before looking up protected rows or changing versions. Keep clinical state transitions out of generic PATCH.
3. Keep signed versions and verified results immutable. Lock the source version before creating a successor and enforce its uniqueness in PostgreSQL. Keep signing and release distinct.
4. Trace attachment bytes from the request through quarantine, validated storage and authenticated download. Keep scan verdicts bound to immutable bytes and handle retries, rejected files and abandoned uploads.
5. Verify scoped totals, cross-patient and cross-doctor denial, stale versions, concurrent actions, rollback on audit failure, patient release gates, numeric units and nested attachment scope. Use synthetic data and record actual evidence and gaps.
