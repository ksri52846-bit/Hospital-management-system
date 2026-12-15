---
name: patient-scheduling
description: Implement and review approved CarePlus patient registry, doctor availability, and appointment workflows across React, Express, and PostgreSQL.
---

# Module 02 engineering

Read the [module specification](../../docs/modules/MODULE_02.md), [role matrix and REST contract](../../docs/modules/MODULE_OVERVIEW.md), and [strict constraints](../../CONSTRAINTS.md). Apply the [React](../react-frontend/SKILL.md), [Express](../node-express/SKILL.md), [PostgreSQL](../postgresql/SKILL.md), [REST](../api-development/SKILL.md), [RBAC](../rbac-permissions/SKILL.md), and [QA](../testing-qa/SKILL.md) procedures.

## Trace ownership and contracts

1. Inspect the shared React router, authenticated API client, Express route registration, Module 01 identity and audit interfaces, migration runner, runtime grants, and test scripts. Document affected callers and permissions. Reuse shared transport, dialogs, validators, errors, and transactions where their behavior fits.
2. Map action, object scope, writable fields, returned fields, state transitions, and audit outcomes for each route. Use current server identity for patient self access and approved assignment inputs for care teams. Treat the role matrix as a domain summary and keep ambiguous grants denied. Apply identical scope and filter predicates to rows and list totals. Apply independent field policy to dashboard and related-resource projections. [OWASP object authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/) · [OWASP property authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/)
3. Use strict allowlists for create, patch, action, query, sort, and output fields. Keep HTTP mapping in controllers, workflow decisions in owning services, and parameterized SQL in repositories. Validate date-only birth dates as real calendar dates and require offset-bearing scheduling instants. Use the configured hospital time zone for reporting day boundaries. Use centralized safe errors and approved Express request controls. [Express security](https://expressjs.com/en/advanced/best-practice-security/)

## Preserve scheduling integrity

- Use database uniqueness for patient numbers, linked accounts where applicable, and doctor registration numbers. Use restricted foreign keys for historical records. Enforce slot start/end ordering and prevent overlap under concurrency. Evaluate a half-open timestamp range exclusion constraint, with adjacent slots allowed, against the supported database and approved extension policy. Record the overlap predicate and migration requirements before implementation. [PostgreSQL range constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT)
- Enforce one active appointment per slot with a partial unique index for `booked` and `checked_in`. Start booking inside the owning service, lock the slot, then recheck current scope, patient eligibility, doctor availability, and future start before inserting. Coordinate archive and availability changes with the same locking protocol wherever they can invalidate those checks. Translate the known active-slot conflict to 409 `SLOT_UNAVAILABLE`. Keep unexpected database diagnostics in restricted, redacted logs. [PostgreSQL partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html) · [PostgreSQL explicit locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- Use one transaction client across appointment and doctor services. For rescheduling, acquire related locks in the documented stable order, recheck the appointment version and replacement slot, and commit the replacement and mandatory audit evidence atomically. Roll back every change on failure. Use approved transitions for cancellation, check-in, and completion. Where idempotency applies, bind replay to actor scope, action, and request content.

## Build React workflows

- Separate pages and forms from domain API adapters. Show live authorized rows and counts, with loading, empty, validation, conflict, and error states. Drop stale responses when identity, patient, doctor, or filters change, and clear patient state on session or scope change. [React data fetching and cleanup](https://react.dev/reference/react/useEffect#fetching-data-with-effects)
- On `SLOT_UNAVAILABLE`, refresh scoped availability and prompt the user to select again. On stale version, reload current data for review. Use the returned version for subsequent changes and show success after server confirmation. Verify keyboard focus, error associations, and responsive tables using existing shared components.

## Verify and hand off

| Area | Required evidence |
| --- | --- |
| Registry | Duplicate identifiers and links are rejected, impossible and future birth dates are rejected, stale patches leave data intact, and archive preserves historical references. |
| Access | Synthetic authorized and denied actors cover self, unrelated patients, assigned staff, front-desk limited fields, nested slots, redacted mutation responses, scoped totals, and denied writes with no business side effects. |
| Slots and appointments | Independent PostgreSQL sessions exercise simultaneous slot publication and booking. Assert a single active booking and the expected loser response. Exercise unavailable doctors, past slots, invalid transitions, and cancellation. Prove failed rescheduling preserves the original booking and successful rescheduling commits a consistent replacement. |
| Audit and migrations | Check required audit evidence on successful mutations and separate denial evidence where required. Verify rollback when mandatory write audit fails. Run migrations on clean and representative upgraded synthetic databases. |
| Browser | Verify scoped navigation and counts, keyboard and responsive behavior, and refreshed slot choices after a conflict. |

Report executed checks, outcomes, changed boundaries, open findings, and owner decisions still needed. Follow the [security release gates](../../SECURITY.md).
