# CarePlus module overview

The [module plan](docs/modules/MODULE_OVERVIEW.md) is the source for all eight implementation modules, their dependencies, the shared REST contract, and the role matrix.

| Module | Ownership and boundary |
| --- | --- |
| 01 | Owns identities, JWT sessions, and role enforcement. Module 02 consumes the existing authentication interface. |
| 02 | Owns patient registry, doctor profiles and slots, and appointments. See the [exact route inventory](docs/modules/MODULE_02.md#inputs-outputs-and-api-requirements). |
| 03 | Owns encounters and clinical notes. References the patient identifier from Module 02. |
| 05 | Owns admissions and ward assignments. Supplies approved, scoped reads to Module 02 when available. |
| 07 | Owns bills and payments. Consumes approved source references. |

Module 02 uses `/api/v1` routes for patients, doctors, doctor slots, and appointments. Lists return scoped rows and totals. Updates and actions use optimistic versions where specified. A competing booking returns HTTP 409 with `SLOT_UNAVAILABLE`. Keep slot validation, booking and required write audit in one transaction.

Resolve admission history and admission-derived counts with Module 05. Obtain a contact-verification contract and explicit patient write, archive, and limited-field authorization before enabling the affected workflows. Keep ambiguous grants closed. Match approved payloads, actions, projections and permission codes before wiring API clients or changing storage.
