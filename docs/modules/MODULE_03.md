# Module 03 · Medical Records and Laboratory

Blueprint references: §§2.06, 2.09 and 5–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own encounter documentation, protected files, lab test catalog and lab order/results lifecycle. Medical Records owns note and document release. Laboratory owns verification and release of lab results and supplies authorized results to the record. Module 04 owns prescriptions and dispensing.

## Functionalities and workflow

- **Medical Records.** Open an encounter and draft notes, upload reports, sign, amend by creating a linked version with reason, and release authorized documents. Audit sensitive reads. Signed content is immutable.
- **Laboratory.** Order a catalog test, collect and track the specimen, process it, enter results, verify and release the report. Version corrections and require a unit for numeric results. Only an authorized verifier may release.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /medical-records` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /medical-records/:id` | Resource UUID | Scoped record |
| `POST /medical-records` | Patient/doctor, optional appointment and encounter notes | 201 scoped record |
| `PATCH /medical-records/:id` | Allowed draft fields and version | Updated scoped record |
| `POST /medical-records/:id/actions` | Allowlisted sign, amendment or release action, version and reason where required | Scoped workflow result |
| `GET /lab-orders` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /lab-orders/:id` | Resource UUID | Scoped record |
| `POST /lab-orders` | Patient/doctor and test, with an optional encounter ID or appointment ID | 201 scoped record |
| `PATCH /lab-orders/:id` | Allowed specimen/status or result/unit fields according to role/state and version | Updated scoped record |
| `POST /lab-orders/:id/actions` | Allowlisted collection, processing, verification, release or correction action, version and reason where required | Scoped workflow result |


| Method and relative path | Input | Output and access |
| --- | --- | --- |
| `GET /medical-records/:id/files` | Record UUID | Scoped attachment metadata |
| `POST /medical-records/:id/files` | Multipart upload | Accepted file metadata for authorized care scope, subject to safe release |
| `GET /lab-tests` | Authorized catalog request | Scoped test catalog |
| `POST /lab-tests` | code, name, price | Catalog creation for an authorized lab admin |

The reference depicts file download. Authorize each retrieval by record scope and release/validation state. The blueprint specifies related metadata and upload routes and leaves the download URL and response contract open.

## Database requirements

- `medical_records`: patient and doctor FKs, optional appointment and previous record FKs, notes, status, nullable signed_at, amendment_reason and released_at. `record_files`: record FK, unique object_key, mime_type, size_bytes and sha256.
- `lab_tests`: unique code, name and numeric(12,2) price. `lab_orders`: patient, doctor and test FKs, optional medical record FK, status, nullable result and unit, optional verifier user and previous-order FKs, nullable released_at. Index lab status and frequent joins.

## Frontend requirements

Show records/reports/files cards, searchable records, note editor, attachments, and scoped signing, amendment and release actions. Show lab requests/in-progress/completed cards, queue, specimen status, result/unit inputs and verify/release controls. Show self-service views only for the patient’s released material.

## Backend and security requirements

Validate record and linked patient identity, assigned encounter, allowed fields, version and transition. Preserve signed and verified history through new linked versions. Scope lab staff to assigned work, nurses to limited assigned notes or reads, and doctors to their assigned encounters. Apply scoped fields to limited administrative lab reads. Validate types, signatures and size, generate private storage keys, quarantine pending required scanning, authorize retrieval, audit access and handle interrupted upload cleanup. Return safe errors for forbidden access, versions and invalid files.

## Dependencies and verification

Modules 01 and 02 supply identity, patients, doctors and optional appointments. For assigned nursing access use the approved assignment context from Module 05 where applicable. Medical Records consumes released lab results, while Laboratory uses scoped encounter identity. Publish a narrow verified billable source to Module 07 and scoped aggregates to Module 08. Verify signed edits, forbidden reads, bad files, stale versions, invalid tests, numeric units, premature release and unauthorized result editing. Resolve verifier eligibility and catalog-admin privileges with the owner.

## Implemented scope

| Actor | Implemented access |
| --- | --- |
| Doctor | Read own encounters and lab orders. Create a note using a checked-in or completed appointment relationship. Edit drafts, sign, release signed notes and create a linked amendment. Read attachment metadata and catalog entries. Request a lab test for a matching encounter or appointment relationship. |
| Patient | Read own released records and lab results. Read only clean, released attachment metadata on a released record. |

Search accepts a record or order UUID prefix or substring. Clinical list rows and totals share a scoped database snapshot. Clinical mutations acquire the existing account locks before domain locks and persist audit evidence in the same transaction. Amendments preserve the original note and allow one successor per version. Migration 006 adds the new tables, indexes, constraints and role grants. Apply migrations and then update the runtime database grants through the existing setup procedure.

Doctors can open the encounter draft form from their checked-in or completed appointments. The scheduling response includes the patient ID for this action only when the doctor owns the appointment and has `records.create`. The draft endpoint revalidates the appointment relationship. Doctors can place an order directly from the encounter detail. Standalone orders may use an appointment ID to validate the care relationship, or an encounter ID to link the result to a record.

## Outstanding decisions and activation

- Keep lab specimen and result editing, verification, release and correction closed until the owner approves lab work assignment and verifier eligibility. Catalog creation requires an approved catalog-administrator grant. Limited administrative fields and nurse assignments also require approved policies.
- Keep upload, file release and download closed pending private storage, a bounded multipart parser, scanning, and cleanup. Reserve `GET /medical-records/:id/files/:fileId/download` for an authenticated attachment response. Verify the parent relationship, actor scope, scan state and release eligibility. Serve with attachment disposition and no-store caching.
- Agree on the Module 07 billable source and Module 08 aggregates before wiring downstream consumers.
- Verify independent PostgreSQL sessions under competing sign and amend requests. Exercise note immutability, audit rollback, own and cross-patient reads, matching encounter identity, unknown catalog tests, numeric units, invalid files and laboratory release prerequisites before enabling the related workflows.

## Engineering references

- Check action, object and field authorization on each request, including indirect resource access and totals. [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
- Limit upload sizes and formats, check signatures, generate server-controlled keys, quarantine pending scanning and store bytes outside the web root. [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

The Doctor dashboard links to encounter and lab order creation with the existing grants and assignment checks. Migration 015 grants no clinical record or lab privileges.
