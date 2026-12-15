# Module 06 · Operation Theatre and Emergency Operations

Blueprint references: §§2.13–2.14 and 5–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own theatre scheduling, surgery staff allocations and emergency case operations. Theatre owns the procedure schedule and its status. Emergency owns urgent registration, clinician-set acuity, team assignment and disposition. Module 05 owns beds and admissions, Module 02 owns patient identity and Module 03 owns signed clinical notes.

## Functionalities and workflow

- **Operation Theatre.** Request a procedure, schedule a theatre and team, obtain clinician confirmation, mark in progress and complete. Cancel with a reason. Prevent theatre and staff overlap under concurrent requests; check staff availability.
- **Emergency.** Register minimal details, support a temporary patient identifier, let an authorized clinician triage and set acuity, assign staff, then transfer or close with appropriate permission. Audit transitions and coordinate transfer to Ward service when admission is required. Acuity and triage are clinician decisions.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /surgeries` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /surgeries/:id` | Resource UUID | Scoped record |
| `POST /surgeries` | Patient, theatre, doctor, procedure and time window | 201 scoped record |
| `PATCH /surgeries/:id` | Allowed schedule fields and version | Updated scoped record |
| `POST /surgeries/:id/actions` | Allowlisted confirmation, progress, completion or cancellation action, version and reason where required | Scoped workflow result |
| `GET /emergency-cases` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /emergency-cases/:id` | Resource UUID | Scoped record |
| `POST /emergency-cases` | Active patient ID or an empty JSON object for unidentified intake | 201 scoped record |
| `PATCH /emergency-cases/:id` | Acuity and/or notes with version, assigned doctor in triaged state | Updated scoped record |
| `POST /emergency-cases/:id/actions` | `set_doctor`, `add_nurse`, `remove_nurse`, `triage`, `request_admission`, `transfer`, or `close` with version and action-specific fields | Scoped workflow result |


`GET /theatres` returns the scoped theatre directory. `POST /surgeries/:id/staff` accepts userId from the authorized scheduler and returns the assignment result. The blueprint does not specify distinct emergency identity-resolution or staffing endpoints.

## Database requirements

- `theatres`: unique name and active flag. `surgeries`: patient, theatre and doctor FKs, procedure_name, starts_at, ends_at and status. `surgery_staff`: surgery and user FKs with unique surgery/user pair. Enforce valid times and concurrency-safe theatre and participating staff conflict checks.
- `emergency_cases`: required patient FK, optional assigned doctor FK, nullable acuity, arrival_at, status and nullable notes. The dictionary has a required patient FK and no dedicated temporary identifier or emergency team field. Confirm temporary identity representation and team assignment persistence while preserving patient ownership and referential integrity.

## Frontend requirements

Show total/today/upcoming surgeries, schedule, theatre/team controls and confirmation workflow. Show total/active/resolved emergency cases, urgent intake, clinician triage and disposition controls. Scope live counts and omit unauthorized clinical fields.

## Backend and security requirements

Use constraints or serialized locking for overlapping theatre and staff allocations. Validate team availability and allowlisted transitions, require authorized clinician confirmation and cancellation reason, and audit case changes. Assigned doctors and nurses receive only applicable case/theatre actions. Hospital administrators manage authorized theatre scheduling and see limited emergency fields; reception registers cases with minimum data. Require explicit closure authorization. Review any break-glass proposal separately as specified in the role policy.

## Dependencies and verification

Module 01 supplies users, Modules 02 and 05 supply patient, clinician and ward/availability context. Emergency requests admission through Module 05 and coordinates case disposition with allocation using a shared transaction where atomic. Module 08 consumes scoped projections. Verify overlapping theatre and staff requests, unavailable staff, invalid status, omitted optional identity, invalid acuity, unauthorized closure, and failure or rollback of an admission handoff.

## Implemented contract and decision record

The theatre workflow starts at scheduled when an administrator submits a request with a complete window. The assigned lead doctor confirms, starts and completes the procedure. An administrator can cancel scheduled or confirmed procedures with a reason. Schedule edits and team additions apply to scheduled procedures. The surgery version advances on each mutation and protects schedule edits and status changes.

- Hospital Administrator has hospital-wide theatre scheduling scope. Doctors see surgeries for which they are the lead doctor, or a team member when allocated. Nurses see their own team assignments. Only the lead doctor can perform clinician transitions. The React forms use the existing patient, doctor and nursing directories. The API accepts the corresponding UUIDs. Staff allocation checks the active user, clinical role and applicable availability sources.
- Theatre writes acquire the existing identity and operations advisory lock before reauthenticating and validating state. All Module 06 scheduling writes use the same transaction lock. The half-open interval permits adjacent reservations. Scheduled, confirmed and in-progress theatre and staff allocations are checked together. Doctor appointments and ward shifts are treated as competing commitments at reservation and confirmation time. Changes made later by the owning modules can affect availability.
- Runtime grants allow theatre directory reads and scoped workflow access through the API. Provision the theatre directory through approved database configuration. Apply migration 010 and reapply the runtime grant script before using the new routes.
- Reception can register a case against an active patient or omit the patient ID. Module 02 creates an unlinked provisional patient with a random `TMP-` number in the same transaction as the case and both audit events. That identifier persists across Ward admission.
- Hospital administrators assign an active, available lead doctor before triage and may add or remove active nurses on registered or triaged cases. Nurse removal ends access and retains the assignment history. Doctors and nurses see only assigned emergency cases. The assigned doctor can read case notes and the disposition reason. Assigned nurses receive acuity and the patient identifier. Administration receives assignment, status and admission metadata. Reception receives intake fields. Lists omit free-text case notes and disposition reasons.
- The assigned doctor records an integer acuity level from 1 to 5 and can update acuity or notes while the case is triaged. CarePlus stores the clinician's selection. Clinical production use requires an approved hospital scale and trained staff. [ACEP and ENA emergency department triage statement](https://www.ena.org/sites/default/files/2025-08/Emergency%20Department%20Triage.pdf)
- From triaged, the assigned doctor may close the case or request Ward admission with a reason. An administrator with both emergency transfer and Ward admission permissions selects the destination bed after the clinician request. Ward allocates the bed on the same PostgreSQL client. Allocation, case disposition and both audit events roll back together.
- Migration 011 adds provisional identity, nurse assignment history, workflow constraints and a unique admission link. Reapply the runtime grant script after migrating.
- List summaries derive from the same scoped relation as list results. Theatre today uses the configured hospital time zone. Search matches procedure labels for surgery and visible case IDs or provisional identifiers for emergency. React uses the existing authentication and navigation.

## Engineering research

PostgreSQL exclusion constraints can enforce non-overlap on a single range table. The theatre invariant spans the lead doctor and team membership, so this implementation serializes validation and writes across both relations through the established transaction lock. A future constraint-based design would need a single authoritative representation of each active reservation. [PostgreSQL range constraints](https://www.postgresql.org/docs/15/rangetypes.html#RANGETYPES-CONSTRAINT)

Apply object checks to each ID-based action and project the fields the caller is authorized to receive. Include list totals, staff assignment and write responses in review. [OWASP API object-level authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/) [OWASP API property-level authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/)

## Local verification

- `npm.cmd test` passed all 14 tests on disposable PostgreSQL 17. Module 06 coverage includes concurrent theatre reservations, staff conflicts, stale versions, provisional intake, invalid acuity, case and field scoping, nurse assignment removal, clinician closure and admission permission.
- Migration 011 applied on a clean database and preserved an existing patient and registered emergency case when upgrading from migration 010. The runtime role could lock an emergency case and end a nurse assignment. Deleting nurse assignment history was denied.
- An occupied bed preserved the pending case and created no admission. A successful transfer linked the Ward admission to the case. A separate synthetic caller failure after Ward allocation rolled back both the admission and its audit event.
- `npm.cmd test -w frontend` passed its two portal tests. The production build passed. Interactive browser, accessibility and dependency audit checks remain open.

Migration 015 permits Main Admin to list theatres and surgeries, schedule surgery and register emergency arrivals. Scheduling requires a configured active theatre. Registration uses the reception projection without clinical notes or acuity. Confirmation, triage and assignment grants are unchanged.
