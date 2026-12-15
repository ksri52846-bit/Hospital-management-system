# Module 07 · Billing and Payments

Blueprint references: §§2.11 and 5–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own itemized bills, billable line snapshots, payment records, receipts, reconciliation, approvals, refunds and voids. Consume authorized patient and billable-service references. Source domains retain clinical and operational state and their service delivery records.

## Functionalities and workflow

Create a draft and add items, issue the bill, record manual/demo payments, issue receipts and reconcile the balance. Refund or void with approval. Preserve prior financial records and link refunds/reversals to the original. Use billable appointment, pharmacy and laboratory sources through narrow service interfaces. The initial scope excludes a real payment gateway and insurance claims.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /bills` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /bills/:id` | Resource UUID | Scoped record |
| `POST /bills` | Authorized patient and validated bill fields | 201 scoped record |
| `PATCH /bills/:id` | Allowed bill fields and version | Updated scoped record |
| `POST /bills/:id/actions` | Allowlisted issue, reconcile, refund or void action under the approved financial policy, version and reason where required | Scoped workflow result |


| Method and relative path | Input | Output |
| --- | --- | --- |
| `POST /bills/:id/items` | Validated item fields and applicable source reference | Item and owning bill result |
| `POST /bills/:id/payments` | amount, method and idempotencyKey from billing staff | Payment result, with equivalent replay returning the prior result |

Receipts and reconciliation are part of the workflow. Confirm exact receipt retrieval and approval contract within the existing resources before adding an endpoint.

## Database requirements

- `bills`: patient FK, unique bill_no, status and nullable issued_at. `bill_items`: bill FK, description, quantity, unit_price numeric(12,2), source_type and nullable source_id; preserve historical descriptions and prices.
- `payments`: bill FK, amount numeric(12,2), kind, method, unique idempotency_key, optional original payment FK and actor user FK. Index bill_id. Use exact decimal arithmetic and preserve the ledger through controlled reversals.

## Frontend requirements

Show total/paid/pending cards and billing list. Provide scoped draft/item entry, issued totals and balance, payment and receipt views and approved refund or void controls with confirmation. Show server-calculated totals. Patients see only their own bills and permitted results.

## Backend and security requirements

Lock the bill before recalculating balance. Validate quantities, amounts, methods, versions and approval. Bind the idempotency key to the original action, actor scope and payload; replay identical requests without a duplicate payment and reject conflicting reuse. Reject overpayment and excess or invalid refunds. Preserve audit evidence with the transaction. Billing staff receive only necessary billable and payment fields, administrators receive authorized financial oversight, and patients receive only their own records.

## Dependencies and verification

### Current implementation limits

Migration 013 permits manual lines and original payments only. Refund and void actions remain denied. The role matrix does not assign request and approval duties. Before enabling reversals, confirm action grants, approval evidence and storage, eligible bill states, partial refunds, and the effect on balances and reconciliation. Before enabling source charges, confirm each event, source identifier, price snapshot, and duplicate and retry policy. Appointment pricing has no field in the current scheduling schema.

Billing writes rejected with 409 or 422 during service execution or route validation record a denied audit event with the error code and request ID. Successful writes retain their transactional audit. After a confirmed payment, the UI withholds further mutations until the updated bill loads. Draft editing and issuing use separate permission checks.

### Verification scope

Modules 01–04 provide identity, patient and appointment references, lab sources and pharmacy dispensing. Module 08 reads authorized finance aggregates. Agree source eligibility and retry/handoff behavior before posting source-generated line items. Verify total mismatch, duplicate payment, conflicting replay, concurrent overpayment attempts, invalid refunds, stale changes and ledger rollback.

Migration 015 permits Main Admin to read bills and create a draft for an active patient. Item edits, issue, payment, reversal and reconciliation permissions are unchanged.
