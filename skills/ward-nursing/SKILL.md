---
name: ward-nursing
description: Design and verify ward, bed, admission, nurse profile and shift workflows in CarePlus.
---

# Ward and Nursing Operations

Read the [Module 05 contract](../../docs/modules/MODULE_05.md), [strict constraints](../../CONSTRAINTS.md), and applicable React, Express, PostgreSQL, RBAC, Secure Coding and Testing and QA skills.

1. Map the caller, action, target relationship and field projection before wiring a route. Preserve scope for lists, counts, nested beds and downstream reads.
2. Reuse the authenticated API client, permission guards, strict schemas, version checks and audit writer. Keep bed allocation writes in the Ward service and account and patient identity in their owning modules.
3. Use one transaction for availability checks, closing or opening allocations and audit evidence. Lock records in the documented order and recheck scope and eligibility under the locks.
4. Store shifts as instants. Validate an active nurse identity, valid ward and half-open shift window. Preserve shift and admission history.
5. Verify clean and upgrade migrations, denied actors, stale versions, competing writes, failed transfers, rollback and audit reconciliation with synthetic fixtures. Verify keyboard navigation and availability refresh in the React workflows.
