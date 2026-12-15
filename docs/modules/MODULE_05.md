# Module 05 · Ward, Bed, Admission and Nursing Operations

Blueprint references: §§2.08, 2.12 and 5–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own the ward and bed registry, admission and allocation workflow, nurse profiles, shifts and ward assignments. Admit or transfer patients through the Ward service regardless of source. Module 02 owns patient identity and Module 06 owns emergency case state and theatre bookings.

## Functionalities and workflow

- **Nursing.** Create a profile, assign an active nurse to a valid ward and nonoverlapping shift, and update duty status. Track nurse identity, shift windows and assigned wards.
- **Wards and admissions.** Configure wards and beds, display scoped availability, select a bed, admit, then transfer or discharge and release the old bed. Permit one active admission per patient and per bed. Transfer closes the old allocation and opens the new one atomically.
- **Handoffs.** Provide scoped admission history and ward assignment context. Publish availability/assignment reads for theatre and accept authorized emergency admission requests through the Ward service.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /nurses` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /nurses/:id` | Resource UUID | Scoped record |
| `POST /nurses` | Validated nurse user, registration and duty fields | 201 scoped record |
| `PATCH /nurses/:id` | Allowed profile and duty fields and version | Updated scoped record |
| `POST /nurses/:id/actions` | Allowlisted nurse workflow action, version and reason where required | Scoped workflow result |
| `GET /wards` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /wards/:id` | Resource UUID | Scoped record |
| `POST /wards` | Validated ward name, type and active state | 201 scoped record |
| `PATCH /wards/:id` | Allowed ward fields and version | Updated scoped record |
| `POST /wards/:id/actions` | Allowlisted allocation or ward lifecycle action, with applicable patient/bed references, version and reason where required | Scoped workflow result |


| Method and relative path | Validated input | Output |
| --- | --- | --- |
| `POST /nurses/:id/shifts` | wardId, startsAt, endsAt from an authorized admin | Shift result |
| `POST /wards/:id/beds` | bedNo from authorized staff | Bed result |
| `POST /admissions` | patientId and bedId from authorized staff | Admission and allocation result |

## Database requirements

- `wards`: unique name, type, active. `beds`: ward FK, bed_no and active, unique ward/bed pair.
- `admissions`: patient and bed FKs, admitted_at, nullable discharged_at. Use separate partial unique indexes on bed and patient where discharged_at is null.
- `nurses`: unique user FK and registration_no, duty_status. `nurse_shifts`: nurse and ward FKs, starts_at and ends_at. Prevent overlaps, check end after start and retain operational history.

## Frontend requirements

Nurse total/on-shift/off-duty cards and roster, profile, shift and duty workflows. Ward total/beds/available cards, ward/bed list and scoped admit, transfer and discharge actions. Present live availability and refresh after a conflict.

## Backend and security requirements

Lock bed for admission and old and new beds in stable order for transfer, recheck availability and scope, and enforce active-patient uniqueness in the database. Keep transfer and mandatory audit evidence atomic. Reject inactive staff, invalid wards, overlaps, invalid discharge or stale changes. Hospital Administrator manages authorized operations. Nurses see self profile and assigned wards; reception sees availability fields; doctors read assigned ward data. Scope any directory reads using the role matrix.

## Dependencies and verification

Module 01 supplies nurse identities and authentication; Module 02 supplies the patient FK. Establish ward master data before nurse shifts. Coordinate assigned care reads with Module 03 and theatre/emergency workflows with Module 06. Module 08 consumes scoped operations aggregates. Verify invalid ward, overlapping shifts, inactive nurse, occupied bed, simultaneous admission including same patient into two beds, transfer conflict, invalid discharge and rollback.

## PostgreSQL foundation

Migration 008 adds the five Module 05 tables and foreign keys, optimistic versions for wards, nurse profiles and admission transitions, and separate partial unique indexes for open patient and bed allocations. Shift validation serializes through a write to the nurse row and uses a half-open interval. No database extension is required. Apply migrations 008 and 009 and reapply the existing runtime grants before starting the updated API.

## Approved Module 05 access

The owner approved option 1. Existing authentication and current database grants apply to every operation.

| Actor | Access |
| --- | --- |
| Hospital Administrator | `wards.read/create/update/beds` for the registry and bed creation. `admissions.admit/transfer/discharge` for allocations and movement. `nurses.read/create/update/shifts` for profiles, duty and shift management. Ward detail includes current allocation references and the 20 most recent allocations for that ward. |
| Nurse | `nurses.read` for their own profile and shifts. `wards.read` for active wards with a current or future shift assigned to them, showing availability and active beds. |
| Receptionist | `wards.read` for active ward and bed availability. |

Nurse and receptionist responses omit patient identities, admission identifiers, versions, and history. Doctor ward access and cross-module handoffs remain pending their assignment and projection policies.

- Ward names and types are descriptive text. Deactivation conflicts when the ward has an active allocation or an unended shift. `POST /wards/:id/beds` adds a bed in an active ward.
- `POST /admissions` accepts the patient and bed UUIDs. `POST /wards/:id/actions` takes `transfer` or `discharge` with an admission UUID and current admission version. Transfer also takes the destination bed UUID and returns the new allocation and the previous allocation reference. The route ward is the current allocation's ward. Discharge closes the allocation. Administrative audit events store action and target references.
- The nurse roster uses `on_shift` and `off_duty` as administrator-maintained duty statuses. Scheduled shifts are separate time windows. `POST /nurses/:id/actions` accepts `set_duty`, current profile version and duty status. `PATCH` supports registration and duty edits. Shift history is limited to the 100 most recent entries.

### Implementation and verification

- Preserve the shared REST envelopes and use strict input schemas and explicit output fields. Enforce actor, action, relationship and field policies for lookups, nested references and filtered totals. [OWASP object-level authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/) · [OWASP property-level authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/)
- After account-policy locks, allocation locks follow patient, ward IDs in UUID order, bed IDs in UUID order, then the current admission. Recheck state and eligibility under lock. Close and open allocations with one transition timestamp and commit audit evidence in the same transaction. [PostgreSQL explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html)
- Keep partial uniqueness as the final guard for open allocations. Map expected conflicts to a safe response after rollback. Verify shift overlaps through independent connections. [PostgreSQL partial indexes](https://www.postgresql.org/docs/16/indexes-partial.html) · [PostgreSQL range types](https://www.postgresql.org/docs/15/rangetypes.html)
- Reuse the React workspace navigation, forms, tables, dialogs and notifications. Show server-projected availability and counts, confirm transfers and discharge, and refresh after conflicts. Keep clinical details and reasons out of browser persistence and logs.
- Verify same-bed and same-patient contention independently. Prove competing failures leave no partial allocation, and a failed transfer preserves the old allocation. Test row, field and count access denials and reconcile successful allocations with audit evidence.

Migration 015 permits Main Admin to create and list wards and nurse profiles, add beds and schedule shifts. The ward detail omits admission identities and history. Admission decisions and duty changes keep the existing policy.
