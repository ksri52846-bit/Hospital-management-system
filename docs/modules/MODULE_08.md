# Module 08 · Dashboard, Reporting and Export

Blueprint references: §§2.15 and 3–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Provide scoped operational monitoring and reports across the application. Read approved projections from operational domains. Business records, corrections and workflow writes stay with Modules 01–07.

## Functionalities and workflow

Select a date range, validate date/filter values, apply role and record scope, aggregate and render results. Provide patients, appointments and revenue KPIs, trends, hospital overview, department summaries and authorized export. Display empty periods clearly and use consistent date definitions and hospital time zone boundaries.

## Inputs, outputs and API requirements

Paths are relative to `/api/v1`.

| Method and path | Input | Output |
| --- | --- | --- |
| `GET /reports/summary` | from, to | Scoped KPI totals |
| `GET /reports/trends` | from, to, groupBy | Scoped trend series |
| `GET /reports/export` | from, to, type | Authorized, size-capped report |

Validate range and allowlist grouping and export type; authorize at export retrieval. Confirm exact KPI definitions, allowed export formats, maximum range/size and reporting eligibility against owner-approved policy.

## Database requirements

Read-only aggregates across scoped source tables. Constrain queries before grouping or totals. Use parameterized SQL, allowlisted dynamic identifiers, scoped indexes and consistent timestamp boundaries. Reconcile revenue and operational totals against authoritative source data. The blueprint introduces no reporting-owned operational tables.

## Frontend requirements

Live patient, appointment and revenue cards, hospital overview line chart, department-wise donut chart, date filters and authorized export controls. Show chart text alternatives and accessible tables or summaries. Support keyboard navigation, responsive charts and loading, empty, error and retry states.

## Backend and security requirements

Authorize Super Admin limited reporting, Hospital Administrator approved reports and staff their respective scoped aggregates. Apply identical scope to cards, trends and exports. Exclude patient identifiers from aggregate results, cap exports and neutralize spreadsheet formulas when applicable. Audit report exports and sensitive access. Use approved reporting privileges and relational queries or scoped read interfaces.

## Dependencies and verification

Depends on all preceding modules for scoped source projections and auditable access. Verify empty data, invalid dates, role leakage, export cap and formula handling, time boundaries and seeded totals reconciliation. Background export jobs and reporting read replicas are future scaling options in the blueprint.

## Implementation plan and approval status

**Approved implementation scope.** The following decisions supersede the open questions in the original inspection through migration 013. The owner approved limited reporting, scoped staff reads, hospital administration reporting and CSV export, read-only database access and minimal shared wiring.

- Count new patient registrations by creation time, including subsequent archives. Exclude provisional emergency identities. Count scheduled appointments by current slot start, excluding cancellations. Group by current doctor specialty. This is a live view, so assignment and specialty changes affect earlier periods.
- Sum successfully recorded original payments by posting time using exact decimals. The synthetic ledger accepts cash and demo entries. No currency conversion or inferred currency symbol. Revisit before any reversal workflow or new payment kinds.
- Use inclusive ISO calendar dates in Asia/Kolkata, at most 365 days. Compare instants against local midnight through the exclusive next midnight. Group by daily, weekly (Monday start) or monthly, clipping partial buckets to the requested range.
- Grant `reports.read` to Hospital Administrator (all three metrics and specialties), Super Admin (registration and appointment counts only), Doctor (own scheduled appointments by doctor user ID) and Billing Staff (own collections by payment actor). Require the relevant operational read grants for staff. Only Hospital Administrator with `reports.export` may export. Other roles have no approved assignment to these measures. Evaluate complete role scopes independently and omit unsupported fields.
- Use a separate read-only reporting connection. Shared integration points are the Express application and pool lifecycle, environment validation, React routes, navigation and the authenticated client for CSV. No changes to domain logic or authentication. Use native SVG and existing UI primitives.

### Architecture and integration points

| Location | Responsibility |
| --- | --- |
| `backend/src/modules/reports/routes.js` and `validation.js` | Authenticate with the existing service, validate strict queries, call the service and return safe HTTP responses. Keep controllers thin. |
| `backend/src/modules/reports/service.js` | Resolve approved actions, fields, relationships and time window once per request. Apply the same rules to totals, series, departments and exports. Require audit evidence before disclosure. |
| `backend/src/modules/reports/repository.js` | Use read-only PostgreSQL access, parameterized values, fixed grouping expressions and scoped source rows before aggregation. Keep independent measures separate to avoid multiplying payments by line items. |
| `backend/src/modules/reports/export.js` | Enforce the approved format, field allowlist and limits before sending any content. |
| `frontend/src/modules/reports/ReportsPage.jsx`, `api.js` and `reports.css` | Use the shared authenticated client, date filters, KPI cards, retry and export controls. Cancel stale requests on scope or filter changes. Clear previous results on identity changes. |
| `frontend/src/modules/reports/ReportCharts.jsx` | Render responsive overview lines and department donut with text summaries, accessible tables, keyboard access, visible focus and reduced motion. Distinguish loading, empty, error and success. Use live responses only. |
| `backend/tests/` and `frontend/tests/` | Test policy, aggregate reconciliation, API behavior and accessible UI states with synthetic data. |

The routes are registered in `backend/src/app.js` and `frontend/src/app/main.jsx`. The navigation entry in `frontend/src/layouts/navigation.js` leads to **Insights → Hospital dashboard** under the existing staff and admin portals. The portal landing pages are unchanged.

### Source inventory

| Owner | Reporting relationship |
| --- | --- |
| 01 Identity | Reuse active sessions, current permissions, role assignments and the application audit writer. |
| 02 Registration | `report_registrations` projects `patients.created_at` where `provisional` is false. |
| 02 Scheduling | `report_appointments` joins appointments to doctor slots by slot ID and doctors by doctor ID. Use slot start, doctor user ID and specialty. |
| 03 Clinical and lab | No clinical note, order, result or attachment access. |
| 04 Prescriptions and pharmacy | No dispensing or inventory reads. Stock movement does not establish payment. |
| 05 Wards and nursing | No ward to appointment or registration mapping has been approved. |
| 06 Theatre and emergency | No clinical data access. Provisional registrations remain excluded. |
| 07 Billing | `report_collections` projects payment timestamps, amounts and actor IDs for original payments. The report never joins payment amounts to bill items. |

### Access and response contract

The dashboard also shows current doctor and bed counts for Super Admin and Hospital Administrator viewers with both `doctors.read` and `wards.read`. These cards use the existing scoped list metadata for doctors and wards independently of the report date range. They do not change the trend or export contracts.

The role list above defines the current grant mapping. For multiple roles, combine authorized metrics and preserve each metric's record scope. Only a hospital administrator can access the specialty distribution or export. No patient access. Staff with no matching measure stay denied. No small-group suppression threshold has been supplied. Review this risk before any real-data use.

- Supply exactly one `from` and `to` as YYYY-MM-DD. Trends also require `groupBy` equal to `daily`, `weekly` or `monthly`. Export requires `type=csv`. Reject unrecognized fields. The dashboard initially selects 30 days ending today in Asia/Kolkata. The reporting zone follows the approved fixed setting independently of the scheduling default.
- Summary returns `{ data: { timeZone, totals, departments? } }`. Metrics are `patients`, `appointments` and decimal-string `revenue`. Omit inaccessible metrics. Department rows contain specialty and appointment count. Trends add `series` with inclusive from/to dates and allowed metrics, including zero periods. The dashboard uses trends for a consistent single-query snapshot of all panels.
- Export returns a UTF-8 CSV attachment. Include daily dates, registrations, appointments and revenue, followed by full-period specialty rows using a separate specialty count column. The 10,000 data row limit excludes the header. The 5,000,000-byte limit includes it. Quote fields, escape embedded quotes and prefix formula-like text with an apostrophe. Reject oversized files before sending headers.
- Use the shared error envelope and request ID. Return 401 for invalid sessions, 403 for denied access, 422 for invalid parameters, 413 for oversized reports, 503 for an unconfigured reporting pool and safe 500 errors for unexpected failures. Never log report contents.
- Scope every source before grouping and parameterize all values. Share only overlapping identical reads keyed by scope including staff IDs, date window, grouping and zone. Retain no completed results. Recheck identity and scope before delivery and require a successful audit write. Each request has its own audit outcome, including denied exports.

### Setup and operational review

1. Review migration `014_reports.sql` before scheduling it. It adds three views and indexes and grants reporting permissions. Index creation can block source writes. The migration records four role grant events and revokes affected sessions. Users must sign in again. Use the established migration command under the migration owner. No operational rows are rewritten.
2. Have the database owner provision a separate unprivileged login without memberships, direct table privileges or schema creation rights. Run `psql -d careplus_dev -v ON_ERROR_STOP=1 -v reporting_role=careplus_reports -f backend/src/db/reporting-grants.sql` as the owner for the local example. Verify the login can only select the three projections and cannot read patient identifiers or modify operational tables.
3. Set `REPORT_DATABASE_URL` privately in the backend environment to that login on the same host, port and database as `DATABASE_URL`. See `backend/.env.example`. Restart the API and rebuild the frontend for single-listener use. No report query falls back to the application pool. The reporting transaction is read-only. If the feature must be disabled, remove the reporting URL and restart the API. Use a reviewed follow-up migration for grant changes.
4. For integration tests use a separate empty, migrated loopback database named `careplus_test_<suffix>` and the reporting grants above. Set `TEST_REPORT_OWNER_URL` and `TEST_REPORT_DATABASE_URL` privately. Keep the platform suite on a different database. Configure trusted local TLS for Node, then run `npm.cmd test`, `npm.cmd test -w frontend` and `npm.cmd run build`. Both database suites require fresh synthetic databases for each run.

### Verification checklist

1. Reconcile each permitted KPI, bucket and export with independently computed synthetic source totals. Include empty windows, multiple bill items, partial payments, repeated patients and events at both boundaries.
2. Test invalid dates, leap days, time-zone transitions, excessive ranges, unknown groups and types, injection strings and duplicate parameters. Check exact cap and one-over-cap exports, spreadsheet formulas and quoting.
3. Exercise unauthenticated, denied, revoked, cross-assignment and multi-role cases across all three endpoints. Check field omission, audit success and failure, and rejection of operational writes by the reporting principal.
4. Inspect PostgreSQL query plans against representative synthetic volumes. Measure read latency against the blueprint's proposed target. Review index changes separately with source owners.
5. Run backend and frontend suites and the production build. Exercise keyboard and mobile layouts, chart alternatives, loading, retry, empty periods, stale requests, permission loss and authorized and denied downloads over HTTPS. Record results before release.
