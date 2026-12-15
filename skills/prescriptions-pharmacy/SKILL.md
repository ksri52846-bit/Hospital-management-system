---
name: prescriptions-pharmacy
description: Implement and verify CarePlus prescription drafting, signing, pharmacy batch receipts and atomic dispensing.
---

# Prescriptions and Pharmacy

Read the [module contract](../../docs/modules/MODULE_04.md) and [strict constraints](../../CONSTRAINTS.md). Apply the [React](../react-frontend/SKILL.md), [Express](../node-express/SKILL.md), [PostgreSQL](../postgresql/SKILL.md), [RBAC](../rbac-permissions/SKILL.md), [security](../secure-coding/SKILL.md), and [testing](../testing-qa/SKILL.md) procedures at the affected layers.

1. Trace each route through authorization, record scope, field projection, service, SQL and audit. Recheck the acting clinician against the encounter for authoring and signing. Verify pharmacist projections using an independent account.
2. Hold the account locks before the prescription lock. Acquire medicine locks in UUID order, then batch locks in expiry and ID order. Share the transaction client across both domain writes. Calculate eligibility on the server using the hospital time zone.
3. Test competing requests against the same prescription and against different prescriptions sharing inventory. Verify equivalent replays, changed keys, expired inventory, and partial allocation rollback. Reconcile balances to the movement ledger and check the audit commit.
4. Exercise the React forms with keyboard access, an empty inventory, invalid fields, stale versions, and confirmation before signing, cancellation, receipt or dispensing. Report verification that depends on owner policy or release infrastructure.
