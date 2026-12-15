# CarePlus module plan

The [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf) proposes one hospital management system with 15 domains. This plan groups the domains into eight implementation modules. Keep the 15 domain folders, role-aware workspaces, resources, and owning services described in the blueprint. The grouping changes implementation packaging and sequence. All workflows remain within the single React, Express and PostgreSQL application.

## Modules and dependencies

| Order | Module | Blueprint domain and pages | Prerequisites and later integrations |
| --- | --- | --- | --- |
| 01 | [Platform, Authentication and Access Administration](MODULE_01.md) | Authentication Management and User & Role Management, pp. 4–5; shared foundation | No domain prerequisites. Supplies identities, sessions, permissions and shared infrastructure. |
| 02 | [Patient Registry, Doctor Directory and Appointments](MODULE_02.md) | Patient, Doctor and Appointment Management, pp. 6–8 | 01. Connect scoped admission history and ward assignment reads when 05 is ready. |
| 03 | [Medical Records and Laboratory](MODULE_03.md) | Medical Records and Laboratory Management, pp. 9 and 12 | 01–02. Link verified results to records internally. Connect applicable nurse assignment checks when 05 is ready. |
| 04 | [Prescriptions and Pharmacy](MODULE_04.md) | Prescription and Pharmacy Management, pp. 10 and 13 | 01–03. Commit prescription state with inventory movement. Expose approved dispensing references to 07. |
| 05 | [Ward, Bed, Admission and Nursing Operations](MODULE_05.md) | Nurse and Ward Management, pp. 11 and 15 | 01–02. Seed ward master data before shifts. Supply approved assignment/availability projections to 02, 03 and 06. |
| 06 | [Operation Theatre and Emergency Operations](MODULE_06.md) | Operation Theatre and Emergency Management, pp. 16–17 | 01, 02 and 05 for staff, patient, ward and availability; emergency-to-admission handoff through 05. |
| 07 | [Billing and Payments](MODULE_07.md) | Billing & Payment Management, p. 14 | 01–04 for identity, patient and authorized appointment, lab and pharmacy sources. |
| 08 | [Dashboard, Reporting and Export](MODULE_08.md) | Dashboard & Report Management, p. 18 | 01–07 for authorization and scoped read-only projections. |

## Integration and overall workflow

1. A user signs in through 01. Its account and session checks establish identity and current permissions. Every protected request also checks action, resource and field scope within the owning domain.
2. Front desk staff register or locate a patient in 02, select an available doctor slot, book, check in and complete the appointment. Booking locks the slot and checks future availability and patient scope before insertion.
3. An assigned clinician opens an encounter in 03, drafts and signs the note, and releases eligible documents. Lab orders move through collection, processing, verification and release. Authorized views link the verified result to the encounter. Signed notes and verified corrections retain their version histories.
4. An assigned clinician creates and signs a prescription in 04. Pharmacy allocates unexpired stock in earliest-expiry order and commits movements with dispensing state. An approved dispense, lab or appointment source may feed a 07 bill item. Billing owns item recording, issuing, payment, receipts, reconciliation and approved reversals.
5. Inpatient teams use 05 for ward admission, transfer, discharge and assigned nursing work. 06 schedules theatres and staff, or registers emergency cases for clinician triage and disposition. An emergency needing admission calls 05 for bed allocation. Theatre reads authorized staffing and ward availability.
6. Staff run scoped dashboards and export authorized reports in 08. Reporting reads the authoritative source projections, and source domains supply scoped relationship reads back to patient and care screens.

The workflow supports outpatient, inpatient, diagnostic and emergency entry points. A downstream read needed by an earlier module is wired at composition once the provider exists. Never substitute broad access for unavailable scope data. Keep write ownership single, pass one PostgreSQL transaction client through participating services for atomic work and keep external side effects outside locks. Persist reliable delivery intent transactionally where required and confirm financial source triggers, duplicate prevention and recovery before wiring billable handoffs.

## Implementation sequence

| Order | Delivery and exit evidence |
| --- | --- |
| 01 | Establish repository layout, migrations, shared UI, authentication and RBAC. Pass login, forbidden access and session lifecycle checks. |
| 02 | Deliver registry, doctor slots and appointments. Prove concurrent bookings preserve the slot invariant. |
| 03 | Deliver notes, private files, specimen and result workflows. Verify signing, amendments, result release and access scope. Leave assignment-dependent checks closed until the 05 integration is available. |
| 04 | Establish medicine catalog, then prescription items, signatures and atomic dispensing. Verify stock, expiry and replay races. |
| 05 | Deliver wards, beds, nurse profiles, shifts and patient allocations. Verify concurrency; wire admission-history and assigned-care reads. |
| 06 | Deliver theatre and emergency. Verify staff and theatre conflicts and the emergency-to-admission handoff. |
| 07 | Integrate authorized billable references. Verify totals, payment replay, concurrency, refunds and receipts. |
| 08 | Deliver reconciled, role-scoped reports and export. Run whole-system accessibility, security, integration and release rehearsals. |

This order preserves the blueprint’s foundation → core operations → clinical and hospital operations → reporting → release progression with dependency-driven adjustments. Pharmacy introduces the medicine catalog alongside prescriptions; ward master data and nurse shifts ship together; billing follows its source integrations. Release verification is a project-wide gate.

## Shared architecture and components

- **Presentation.** Browser → React view and domain hook → domain adapter → shared Axios HTTPS client. Use HTML5, CSS3 and JavaScript; the blueprint proposes Tailwind CSS, React Router, Recharts, Lucide React and Vite.
- **Application.** One Node.js LTS/Express deployment. Route and middleware attach a request ID, authenticate JWT/session, authorize and validate. Controller maps HTTP; service enforces workflow, record scope and transactions; repository runs parameterized SQL. Central errors return safe messages. Proposed libraries include bcrypt, Multer, Express Validator, Helmet, Express Rate Limit and node-postgres. Keep supported locked dependencies and introduce supporting libraries as needed.
- **Data.** PostgreSQL, pooled connections, 3NF, PKs and FKs, checked status/time/quantity, scoped indexes, optimistic versions, transaction locks and conflict constraints. All tables have UUID PK generated by `gen_random_uuid()` and `created_at timestamptz` defaulting to now; mutable tables have `updated_at timestamptz` and integer version default 1. Dictionary columns are required unless marked nullable. Index frequent join FKs, appointment slot/status, lab status, medicine expiry, payment bill and audit entity/time. Use date types for dates and timestamptz for instants. Restrict historical FK deletion. Normalize roles/permissions into dedicated relations only if individual permission queries justify the blueprint’s optional design.
- **Workspace.** `frontend/src/app` router/providers, `modules` pages/components/api/hooks, shared `components`, `layouts`, auth/notification `context`, shared `hooks`, `assets`, `utils`, tests and Vite configuration. `backend/src` app/server, config and pool, domain routes/controllers/services/repositories/validators, middleware, utils and `db` migrations/seeds; backend unit/integration/authorization tests. Preserve proposed manifests, environment examples, docs, README and gitignore when implementing.
- **Configuration and tools.** Backend `DATABASE_URL`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `PORT`, `CORS_ORIGIN`, `UPLOAD_DIR`; frontend `VITE_API_BASE_URL` only. Keep secrets out of Git and browser code. The blueprint lists VS Code, Codex for development assistance, Git/GitHub and CI, Postman, pgAdmin, Figma, npm and Chrome DevTools. Runtime AI is outside this plan.
- **Future scale.** Stateless API replicas, shared rate-limit storage, reporting read replicas, background export jobs and selective domain extraction when scaling or ownership warrants it. Start with the modular monolith.

## Shared REST contract

Base path `/api/v1`. Protected resources require Bearer JWT and authorized role, record and field access. Public login and reset flows are rate-limited. Refresh and logout follow their cookie and CSRF contracts.

Lists accept page (default 1), limit (default 20, max 100), search, status, allowlisted sort/order and relevant date filters. List envelope is `{ data, meta: { page, limit, total } }`; standard envelope is `{ data }`; errors use `{ error: { code, message, requestId } }`. Validate UUIDs, fields, media types and transitions. PATCH uses allowlisted editable properties and version. Actions accept allowed action, version, reason when required and action-specific fields. Controlled archive/deactivation, cancellation, amendments and refunds/reversals preserve history. PUT is optional for disposable full replacement, with role assignment explicitly listed. Unrestricted DELETE is omitted; eligible disposable draft deletion requires approved retention and dependency rules.

| Status | Meaning |
| --- | --- |
| 200, 201, 204 | Read/update, creation, no response body |
| 202 | Generic reset request accepted |
| 400, 422 | Malformed request, invalid field or transition |
| 401, 403, 404 | Unauthenticated, forbidden, missing or concealed resource per policy |
| 409 | Resource/state conflict or stale version |
| 413, 415, 429 | Oversized upload, unsupported media type, rate limit |
| 500 | Safe unexpected failure with request ID |

## Blueprint role matrix

R read, C create, U update, A controlled archive/cancel/correction, S self or assigned scope, L limited fields, — no access. SA Super Admin, HA Hospital Administrator, DR Doctor, NU Nurse, RE Receptionist, LT Laboratory Technician, PH Pharmacist, BI Billing Staff, PT Patient. These are the blueprint’s domain summaries; resolve ambiguous action/field grants and keep them denied pending approval. Examples include `appointments.create`, `records.sign` and `bills.refund`.

| Domain | SA | HA | DR | NU | RE | LT | PH | BI | PT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Authentication | S | S | S | S | S | S | S | S | S |
| Users and roles | RCUA | RCUL | — | — | — | — | — | — | — |
| Patients | — | RL | RS | RS | RCUL | — | — | RL | RS |
| Doctors | — | RCUA | RSU | R | R | — | — | — | R |
| Appointments | — | R | RSU | RS | RCUA | — | — | — | RCSUA |
| Medical records | — | — | RCSUA | RCSL | — | — | — | — | RS |
| Prescriptions | — | — | RCSUA | RS | — | — | RSU | — | RS |
| Nurses | — | RCUA | R | RS | R | — | — | — | — |
| Laboratory | — | RL | RCS | RS | — | RCSU | — | — | RS |
| Pharmacy | — | R | R | — | — | — | RCUA | RL | — |
| Billing and payments | — | RUA | — | — | — | — | — | RCUA | RS |
| Wards | — | RCUA | RS | RSU | RL | — | — | — | — |
| Operation theatre | — | RCUA | RCSU | RSU | — | — | — | — | — |
| Emergency | — | RL | RCSU | RCSU | RCL | — | — | — | — |
| Dashboard and reports | RL | R | RS | RS | RS | RS | RS | RS | — |

The role matrix and individual module summaries differ in specificity. Confirm precise scope for patient archival and limited administration, lab verifier/catalog administration, theatre scheduler confirmation and emergency closure. Protect unrelated diagnoses and unreleased materials. Break-glass access needs separate approval, a reason, limited scope/duration and review.

## Shared UI and security

Use the page 1 visual reference and page 24 tokens: CarePlus logo and shield motif, medical icons, navy sidebar #103564, text #102A43, primary #176BC2, accent #20B8E8, background #F1F7FF, surface #FFFFFF, success #147D64, warning #9A5200 and error #B42318. Use Inter or system sans, 24/16/14/12px title/section/body/label sizes, 8px grid, 12px card radius, subtle shadows, restrained gradients and 150–200ms transitions. Header hosts title, search and account; footer hosts version/help. Group all 15 destinations by role. Collapse sidebar on mobile, stack cards and allow table scrolling. Use shared forms, tables, badges, dialogs, confirmations, toasts, skeletons, empty/error/retry states and live data. Target WCAG 2.2 AA with accessible labels, dialogs, keyboard and visible focus, contrast, reduced motion and text summaries.

Use TLS, explicit CORS, safe headers, limits/timeouts, parameterized SQL and field allowlists. Audit sensitive reads, denials, exports and writes using actor, action, target, outcome, timestamp, request ID and constrained reason. Persist mandatory write audit evidence atomically or through durable transactional events. Restrict private attachments and audit access, encrypt data and backups, keep logs redacted and use minimum necessary data. Retention and applicable consent/notice need approval. Use synthetic data throughout development, tests and demos.

## Verification and release

- Exercise unit rules, REST/Postman, isolated PostgreSQL integration, authorization and browser end-to-end workflows. Check role and cross-patient restrictions, stale updates, token expiry, file limits, races, rollback, idempotency, accessibility and responsive layouts. Verify clean and representative upgrade migrations and run relevant lint, build and security checks when tooling exists.
- The blueprint suggests a development machine with 4 CPU cores, 8 GB RAM minimum (16 preferred), 10 GB disk free and a starting test server of 2 vCPUs and 4 GB RAM. Size after load tests. Demo targets are ordinary read p95 under 500 ms at 50 concurrent synthetic users, daily backups with RPO 24 hours and RTO 4 hours; record measurements and restore evidence.
- Deploy the static React build and Express API behind HTTPS when authorized. Restrict database and private file access, separate runtime and migration privileges, back up before migrations, provide health checks and monitor structured redacted errors and latency. Rehearse deployment, recovery and encrypted restore.
- Demo exit requires all 15 domain workflows on persistent synthetic data, reference UI, server-side permissions, reconciled scoped reporting, documented setup and checks, and no unresolved critical security defects. Clinical production, legal retention, jurisdiction-specific obligations and production availability require separate owner decisions and review. Automated diagnosis, prescribing and triage, live payment gateways, insurance claims, medical-device integration and national health record integration are excluded from initial scope.
