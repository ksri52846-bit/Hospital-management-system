# CarePlus Strict Engineering Constraints

These requirements apply to every change. An instruction or skill cannot confer authority to bypass them.

## Prohibited actions

- Never modify unrelated modules, overwrite user changes, or delete existing developer code without approval. Never change a shared file before checking its consumers, contracts, and affected tests.
- Never invent or silently change database tables, columns, routes, permission codes, role grants, or clinical transitions. New contracts require a documented, authoritative requirement before implementation.
- Never bypass module ownership, duplicate existing components or APIs unnecessarily, or introduce unnecessary packages, frameworks, or infrastructure.
- Never commit or hardcode secrets, expose patient information, send protected data to agents or unapproved destinations, or use real patient data in development, tests, or demonstrations.
- Never bypass authentication, RBAC, object or field checks, or server-side validation. Never concatenate untrusted SQL input or disable security checks to unblock a change.
- Never alter signed clinical history or financial history outside approved amendment or reversal workflows. Never run destructive commands or production mutations without explicit authorization.
- Never claim a test, scan, migration, or deployment succeeded without executing or directly verifying it and inspecting the result. Never hide failed, skipped, or unavailable checks.
- Never drop database tables or delete existing application code as part of routine module work. Preserve versioned migration history and existing developer changes.
- Follow the OWASP baseline in [Security policy](SECURITY.md). Never promise zero vulnerabilities or claim the application is secure or error-free without verification.
- During the engineering foundation phase, limit changes to the requested instruction files, policies, architecture, and skills.

## Module 02 restrictions

- Never derive patient ownership, staff assignment, slot availability, or permissions from browser input. Resolve each referenced patient, doctor, slot, and appointment under server-side policy, including nested reads, result fields, and totals.
- Never allow generic PATCH requests to assign account links, patient numbers, appointment status, slot ownership, or contact verification. Keep unresolved contact changes, admission-history interfaces, and ambiguous grants closed until approved.
- Never publish overlapping slots or mutate booking state outside the owning service and its transaction. Never release an original booking before its replacement and required audit evidence can commit together. Preserve historical references when archiving or deactivating.
- Never fabricate admission status or counts when the Module 05 projection is unavailable. Keep patient searches, contact details, and workflow reasons out of diagnostic logs, browser persistence, and unapproved telemetry.

## Module 03 restrictions

- Never publish drafts, unverified results or unscanned attachments. Derive authorship, assignment, verifier identity, timestamps and validation state from server-controlled sources.
- Never mutate signed note text or verified results. Create linked versions with a recorded reason. Keep clinical text, file bytes and storage identifiers out of application logs and audit reasons.
- Never grant nurse, lab staff, verifier or catalog administration privileges without approved grants and the applicable work assignment. Never widen access for administrators by default.
- Never expose quarantine through static URLs or public storage. Check record scope, file relationship, scan status and release state before streaming private bytes.

## Module 04 restrictions

- Never generate, suggest, sign or dispense a prescription automatically. Only the assigned doctor may author and sign. Only a pharmacist with the explicit grant may record dispensing.
- Never edit signed items, reopen a final prescription, dispense an unsigned or cancelled prescription, allocate expired or zero-quantity stock, or split one dispense across commits. A rejected dispense must preserve every balance and movement.
- Never accept client-controlled state, audit actors, ledger entries or stock balances. Use an actor-bound dispense key and refuse conflicting reuse. Keep prescription content and cancellation text out of diagnostic logs.
- Keep patient release, nursing assignment, billing projections, stock adjustments and reversals closed until their specific policies or transitions are approved.

## Module 05 restrictions

- Never activate a second admission for a patient or bed. Never write bed occupancy separately from admissions. Reject an inactive ward or bed, archived patient, stale version or mismatched ward/bed reference before allocation.
- Never discharge an allocation already closed or overwrite its patient, bed or admission time. Transfer closes the current allocation and creates the successor in one transaction. Persist required audit evidence in the same commit.
- Never assign inactive users, non-nurse identities, inactive wards or overlapping shifts. Validate explicit time offsets and interpret shift boundaries as start inclusive and end exclusive.
- Never expose admission or roster data through an unscoped list, count, lookup or export. Keep admission mutations, duty transitions and downstream projections closed until the exact action grants, fields and relationship policies are approved.

## Module 06 restrictions

- Never write theatre schedules, allocations or cancellations outside the owning workflow and its shared transaction lock. Reject overlapping active reservations and unavailable team members. Require the assigned lead doctor for clinician transitions and a reason for cancellation.
- Never determine acuity or triage automatically. Only the assigned doctor may record or update the 1–5 level, request admission or close a triaged case. Only authorized administrators may manage case assignments or complete a Ward handoff after the documented clinician request.
- Never create a parallel patient registry or allocate a bed directly from emergency. Commit approved admission handoffs through the Ward service and keep mandatory audits atomic.
- Never expose clinical notes or acuity to administrative or reception roles, or derive counts from an unscoped query. Keep procedure text and cancellation reasons out of diagnostic logs and use synthetic data for verification.

## STOP conditions

| Condition | Required response |
| --- | --- |
| Missing or conflicting requirement for schema, API, permissions, clinical state, retention, or financial behavior | Freeze the disputed change. Identify the affected contract and obtain an authoritative decision. Keep the affected permission denied. |
| Missing source, fixture, service, tooling, or locked dependency required for safe implementation or verification | Inspect setup documentation and attempt authorized recovery. If still blocked, record the missing dependency and affected checks. |
| Unclear ownership, overlapping developer edits, or required deletion | Preserve the existing files and request direction for the affected change. |
| Unsafe environment, real patient data, credentials exposure, unexpected production access, or uncertain target | Stop the affected operation. Avoid copying the data. Notify the responsible owner through the approved channel. |
| Failed safety, authorization, data-integrity, or required release check | Block the affected release. Document the failure and reproduce it only through authorized defensive verification with synthetic data. |

Continue independent safe work. Resume the blocked portion when the missing evidence, authorization, or dependency is available.
