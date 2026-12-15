# CarePlus Coding Standards

## Maintainability

- Apply SOLID at meaningful boundaries. Give each component or function one responsibility, keep interfaces narrow, and inject clocks, repositories, or external clients where that makes behavior testable. Keep public contracts compatible as implementations change.
- Apply DRY to stable repeated rules and API behavior. Use KISS and YAGNI to keep control flow direct and avoid speculative abstractions, features, or configuration. Prefer explicit domain names such as `patientId`, `slotId`, and `releasedAt`.
- Use established language, formatting, naming, and module import conventions. When setting a first convention under an approved implementation task, use PascalCase for React components and camelCase for JavaScript functions and values, and follow the blueprint's snake_case SQL fields.
- Keep comments focused on non-obvious decisions such as lock ordering, access constraints, or compatibility. Document public contracts and important side effects. Use consistent domain errors and preserve underlying diagnostic context only in restricted, redacted logs.

## React

- Separate pages, reusable presentation, domain hooks, and API adapters. Keep state at its narrowest useful scope, derive values from source state, and reserve shared state for actual shared needs. Cancel or disregard stale requests when patient or encounter context changes.
- Reuse existing form, table, and dialog primitives. Validate locally for feedback and render server field errors. Provide loading, empty, success, error, and retry states. Handle stale versions and refresh failures explicitly.
- Use semantic HTML, accessible names, error associations, visible focus, keyboard interaction, and responsive layouts. Keep access tokens in memory, clear patient-specific state on identity or scope changes, and render user-supplied text safely.

## Node.js and Express

- Use routing and middleware for transport and common controls, controllers for mapping HTTP, services for domain policy and transaction coordination, and repositories for SQL. Keep validation schemas with the owning module and share only stable, general validators.
- Validate all external input and allowlist writable and returned fields. Map known domain failures through the centralized error handler. Propagate unexpected errors with request correlation and return a safe response.
- Await asynchronous operations and handle cleanup on failures. Honor timeouts and transaction limits. Keep framework response objects and request globals out of business logic.

## PostgreSQL

- Normalize operational data where appropriate and preserve required historical snapshots. Use primary and foreign keys, uniqueness and check constraints, and indexes based on scoped query paths. Review write costs and query plans for material index changes.
- Use version-controlled migrations and parameterized queries. Map dynamic identifiers through fixed allowlists. Use one transaction client for all participating queries, enforce deterministic lock order, and test rollback and concurrency on PostgreSQL.
