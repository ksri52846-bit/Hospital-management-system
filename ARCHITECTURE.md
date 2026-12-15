# CarePlus System Architecture

This is the intended architecture for the documentation-only foundation. Use the [CarePlus technical blueprint](CarePlus_Project_Documentation.pdf) for module workflows, data dictionary, role policy, and approved API contracts. The initial system serves one hospital with synthetic data for development and demonstration.

## Stack and request path

React renders the browser interface. The shared API client sends HTTPS REST requests to Node.js and Express. JWT establishes identity and server-side RBAC, object scope, and field rules determine effective access. PostgreSQL stores durable workflow state.

```text
React page and domain hook
  ↓
Domain API adapter and shared API client
  ↓ HTTPS /api/v1
Express route and request controls
  ↓
JWT authentication and active session verification
  ↓
RBAC action check and request validation
  ↓
Controller and domain service
  ↓
Object scope, field policy, and workflow checks
  ↓
Repository and PostgreSQL transaction
  ↓
Scoped response or centralized safe error
```

Explicitly approved public auth routes use their own validation and rate controls. Cookie-authenticated endpoints apply CSRF controls. Scope predicates constrain repository reads and writes, including lists and indirect resources. Stateful writes recheck authorization and invariants against current state where required.

## Ownership and dependencies

| Area | Owner and boundary |
| --- | --- |
| Identity | Authentication and User & Role Management own credentials, sessions, roles, and account lifecycle. |
| Scheduling and people | Patients, Doctors, Appointments, and Nurses own their respective identity records, availability, bookings, and shift workflows. |
| Clinical | Medical Records, Prescriptions, and Laboratory own record signing, prescription lifecycle, and verified result release through explicit service interfaces. |
| Hospital operations | Pharmacy owns batches and stock movements. Billing owns bill items, payments and reversals. Wards own admissions and beds. Operation Theatre owns theatre and staff allocation. Emergency owns emergency cases and clinician-set acuity. |
| Reporting | Dashboard & Reports reads approved projections with the caller's scope and export limits. Write ownership stays with source domains. |

Organize the proposed workspace under `frontend/src/modules`, `backend/src/modules`, and `backend/src/db` for migrations and synthetic seeds, following blueprint conventions as the repository is initialized. Domain modules expose narrow services. Cross-module transactions pass a single PostgreSQL client. Direct writes into another module's data belong through its owning service. Keep shared middleware, configuration, UI primitives, and error handling focused.

## State, contracts, and data boundaries

- The browser receives scoped response fields and keeps the access JWT in memory. The API validates JWT claims, active session, current grants, and applicable CSRF evidence. Sensitive attachments use private storage behind scoped download authorization.
- Use versioned REST contracts under `/api/v1`, stable envelopes, and allowlisted state transitions. Resolve stale edits and competing claims through explicit conflict responses.
- Database constraints guard identity and resource integrity. Use optimistic versions for mutable records, row locks and uniqueness for double booking and concurrent allocation, and idempotency for payment replay. Preserve signed records and financial history through approved amendments or reversals.
- Booking uses patient scope and an available doctor slot. Care teams link signed records to prescriptions and verified lab results. Dispensing coordinates prescription state and stock, and authorized billable events can feed billing. Emergency admission and ward transfer coordinate admission and bed allocation. Document each cross-domain commit and retry boundary before implementation.

## Deployment and implementation sequence

Deploy the static React build and Express API behind HTTPS when release work is authorized. Keep PostgreSQL and private attachments outside public access. Use distinct environment credentials, sensitive-operation audits, safe health checks, and encrypted backup restoration rehearsals. See [Security policy](SECURITY.md).

Follow the blueprint sequence after the foundation is approved. Establish application structure and identity first, then core operations, clinical workflows, hospital operations, reporting, and release verification. Microservices, external payment and clinical integrations, and runtime AI require separate scope decisions. Supporting tools should follow repository convention and implementation need.
