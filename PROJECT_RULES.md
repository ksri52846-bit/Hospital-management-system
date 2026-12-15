# CarePlus Project Development Rules

## Development workflow

1. Identify the approved task, affected blueprint sections, existing acceptance criteria, and applicable skills. Inspect repository state before editing.
2. Trace contracts and callers. For an affected workflow, identify the owning module, role and record scope, state transitions, audit events, transaction boundaries, and failure behavior.
3. Implement a focused change through the product's normal entry points. Keep public contracts and stored data compatible unless the task explicitly approves a transition plan.
4. Run the existing lint, build, test, and security checks relevant to the change. Record commands, results, and verification gaps in the handoff.
5. Synchronize affected API, permission, migration, configuration, and workflow documentation with the change. Use synthetic examples.

## Module ownership and integration

- Keep module-specific UI and server behavior in their owning modules. Export narrow service interfaces for cross-module workflows. Avoid circular imports and cross-module repository imports. Read shared data through explicit interfaces or approved reporting queries with equivalent scope controls.
- Route frontend requests through the shared API client and domain API adapters. Keep data access out of visual primitives. Treat server responses as authoritative for permissions, workflow state, totals, and versions.
- Use the owning service to start a transaction and pass its client through required repositories and participating services. Migrations own schema history. Keep test connection settings and synthetic seeds separate from deployed data.
- Match the versioned REST contract for methods, routes, fields, statuses, pagination, scope, and errors. Document compatibility before changing an exposed contract and cover existing clients in verification.
- Promote UI or server helpers to shared code only when consumers share stable behavior. Keep domain concepts in their modules. Before editing shared code, inspect imports, re-exports, configuration consumers, and affected tests.

## Git, review, and evidence

For [Module 04](docs/modules/MODULE_04.md), record endpoint grants, response fields, the dispense transaction and lock order, the hospital-local expiry rule, and evidence that the movement ledger reconciles after success and rollback. Use the [Module 04 skill](skills/prescriptions-pharmacy/SKILL.md).

For [Module 03](docs/modules/MODULE_03.md), record the action grants, clinical transitions, storage lifecycle, integration projections and audit evidence. Apply the [Module 03 skill](skills/medical-records-laboratory/SKILL.md) to implementation and verification.

For [Module 02](docs/modules/MODULE_02.md), map each endpoint and action to an approved permission, relationship, input allowlist, response projection, and audit requirement before coding. Record the shared lock order and the operations that follow it. Use the [Module 02 skill](skills/patient-scheduling/SKILL.md) for implementation and verification.

- Where Git is available, inspect status and diff, preserve local changes, and follow established branch, commit, and pull request conventions. Use reviewable commits and include lockfile changes with approved dependency changes. Obtain authorization before publishing, rewriting history, or deleting branches or developer work.
- Keep generated output, secrets, real records, and local environment overrides out of commits. Record dependency rationale and verify licensing, maintenance, and known security findings.
- For each change record affected modules, contract and permission impact, migration or recovery requirements, tests executed, and open risks. Use [Security policy](SECURITY.md) for review and release gates.
