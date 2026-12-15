# Module 04 · Prescriptions and Pharmacy

Blueprint references: §§2.07, 2.10 and 5–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own the prescribing lifecycle, medicine catalog, batches, stock and dispensing. Prescriptions owns drafts, items, signatures and prescription state. Pharmacy owns inventory, batch allocation and stock movements. Billing owns financial entries and consumes approved dispensing source data.

## Functionalities and workflow

- **Prescriptions.** Create a prescription for an encounter and enter medicine, dose, frequency, duration and positive quantity. Authorized assigned clinician signs. Pharmacist verifies and dispenses signed prescriptions once. Controlled cancellation requires a reason. Patients see their own released prescriptions.
- **Pharmacy.** Maintain medicines and prices, receive batches, track expiry, low stock and stock movements, verify eligible signed requests, and dispense from earliest-expiring eligible stock. Reject expired batches and insufficient stock.
- **Dispensing handoff.** One transaction locks the prescription and eligible batches, verifies signed state and available quantities, records stock movements and commits the prescription dispensing state through the prescription service. Any failure rolls back both. Expose approved billable references and quantities to Module 07.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /prescriptions` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /prescriptions/:id` | Resource UUID | Scoped record |
| `POST /prescriptions` | Encounter, assigned doctor and validated draft fields | 201 scoped record |
| `PATCH /prescriptions/:id` | Allowed draft fields and version | Updated scoped record |
| `POST /prescriptions/:id/actions` | Allowlisted sign, dispense or cancel action, version and reason where required | Scoped workflow result |
| `GET /medicines` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /medicines/:id` | Resource UUID | Scoped record |
| `POST /medicines` | Validated SKU, name, category, reorder level and unit price | 201 scoped record |
| `PATCH /medicines/:id` | Allowed catalog fields and version | Updated scoped record |
| `POST /medicines/:id/actions` | Allowlisted stock or dispensing workflow action, version and reason where required | Scoped workflow result |


`POST /prescriptions/:id/items` accepts medicineId, dose, frequency, duration and quantity on a doctor-owned draft. `POST /medicines/:id/batches` accepts batchNo, expiryDate and quantity from an authorized pharmacist. Both return owning-domain results. Dispensing entry points must coordinate through the same stock and prescription transaction.

## Database requirements

- `prescriptions`: record and doctor FKs, status and nullable signed_at. `prescription_items`: prescription and medicine FKs, dose, frequency, duration, positive integer quantity.
- `medicines`: unique sku, name, category, reorder_level and unit_price numeric(12,2). `medicine_batches`: medicine FK, batch_no, expiry_date and nonnegative quantity; unique medicine/batch pair; index expiry.
- `stock_movements`: batch FK, optional prescription item FK, delta, reason and actor user FK. Preserve inventory history and reconcile movement and balances.

## Frontend requirements

Show prescription total/today/pending cards, prescription form, item editor, status and assigned actions. Show medicines/low-stock/out-of-stock cards, stock table, batch receipt and authorized dispense controls, with server-confirmed inventory and conflict feedback.

## Backend and security requirements

Check signing clinician, draft and signed state, scopes and versions. Allow nurses assigned-read access and pharmacists the signed prescription fields necessary to dispense. Administrators have inventory view, doctors have the authorized pharmacy read and billing staff have limited billable fields. Keep patients to own released information. Audit signing, cancellation and stock/dispense writes. Preserve history and prohibit automated prescribing.

## Dependencies and verification

Modules 01–03 supply actor, patient scope, doctor and encounter references. Module 07 consumes approved dispensing sources and Module 08 reads scoped projections. Set up the medicine catalog before inserting prescription items. Verify invalid quantities, unsigned and duplicate dispense, expired batches, simultaneous dispensing, insufficient stock and rollback. The blueprint leaves the exact billable event trigger and any release-state details outside its route examples for owner confirmation.

## Implemented contracts

| Actor | Access |
| --- | --- |
| Doctor | `prescriptions.read/create/update/sign/cancel` for the doctor's own encounters, and `medicines.read` for the catalog and availability. Mutations recheck the active doctor and patient relationship. |
| Pharmacist | `prescriptions.read/dispense` for signed and dispensed entries. Responses omit encounter and clinician identifiers. `medicines.read/create/update/receive` provides catalog and batch operations. |
| Hospital Administrator | `medicines.read` for catalog and available balances. |

- Draft creation accepts `recordId`, `doctorId`, and optional `items`. Draft PATCH replaces the editable items with a version check. Item POST adds one item with the current prescription version. Each prescription holds at most 30 items. Signing requires at least one item. An owning doctor may cancel a draft or signed prescription with a reason.
- Dispensing uses a UUID `Idempotency-Key` header and the signed version. An equivalent successful replay by the same pharmacist returns the previous result without another stock movement. The pharmacist confirms that the prescription being dispensed is the selected one.
- Pharmacy considers a date-only batch ineligible from the start of its expiry date in the configured hospital time zone. Batch receipt accepts a future expiry. `POST /medicines/:id/actions` accepts `receive` with the medicine version and the same batch fields as the dedicated receipt route.
- Prescription summaries count dispensed entries within the existing read scope. The pharmacist's inventory summary counts batches with units on hand that expire after the current hospital date and within 30 calendar days. Batch detail uses the same hospital date for its status labels. Filtered totals and pagination remain independent of the summary cards.
- A doctor can print the signed or dispensed prescription already in their own encounter scope. Printing uses the existing detail response and omits the editable controls and surrounding workspace. Stock adjustments and reversals remain pending approval of permissions and audited transitions.
- Dispensing takes the account lock, the prescription row, then medicine rows in UUID order and eligible batch rows in expiry and ID order. Prescription status, stock balances, movements and audit commit together. Approved financial postings and reporting integrations await Modules 07 and 08. Patient release and nurse assignment require approved scope and field rules.
- Apply migration 007 and reapply the runtime grants in the existing database setup procedure. The SQL guards protect signed items and final states. The runtime account can insert stock movements and read them for reconciliation.

## Security verification references

- Use ASVS 5.0.0 as the verification baseline and record evidence for validation, authorization, audit and business logic. [OWASP ASVS](https://owasp.org/projects/asvs/)
- Check every resource identifier against the authenticated actor, including nested items, encounter IDs, filtered totals and action requests. Include cross-account regression cases. [OWASP API Security API1](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
- Acquire row locks in a consistent order and use one transaction for all dispensing writes. Verify a losing request leaves stock and ledger unchanged. [PostgreSQL explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html)

Migration 015 allows Main Admin to read the medicine catalog and create entries. Batch details, receipts and dispensing remain pharmacist actions. Authorized doctors can open prescription drafts from their dashboard.
