# CarePlus Security Policy

## Verification baseline

Use [OWASP ASVS 5.0.0](https://asvs.owasp.org/) as the technical verification baseline and [OWASP Top 10](https://owasp.org/www-project-top-ten/) for risk awareness. Use ASVS Level 2 as the engineering target for authenticated workflows handling sensitive records. Before release, review applicability and higher-assurance needs with the security owner. Track versioned requirement IDs, applicable endpoints or infrastructure, control owners, evidence, and open findings. Require documented rationale for inapplicable items. A verification target is distinct from an attestation.

## Identity and sessions

- Hash passwords with the blueprint's bcrypt choice and a workload-tested cost. Enforce approved password length and screening policy. Handle bcrypt's input length limit explicitly and avoid silent truncation. Store only hashes. Generate cryptographically random single-use reset and refresh secrets, store their hashes, and bound their lifetime. Use generic authentication and reset responses.
- Sign short-lived access JWTs with managed keys. Use an explicit allowed algorithm and validate signature, issuer, audience, expiry, required claims, and session binding. Define lifetimes and key rotation in reviewed configuration. Avoid including patient information or treating token permissions as current policy.
- Keep the access JWT in browser memory. Store refresh credentials in HttpOnly, Secure, SameSite cookies with narrow scope where compatible. Rotate refresh secrets atomically, detect reuse, and define recovery for concurrent refreshes without creating parallel valid successors. Revoke sessions on logout, reset, account disablement, role changes, or confirmed compromise per session policy. Enforce revocation on protected requests through current server-side session checks.
- Rate-limit login, reset and refresh by appropriate account and network keys. Validate proxy configuration before trusting forwarded addresses. Use monitoring to identify brute force and credential stuffing without logging submitted credentials.

## Threat controls and evidence

| Risk | Required control and verification |
| --- | --- |
| SQL injection | Parameterize values and map sortable identifiers through static allowlists. Verify invalid filters are rejected and authorized filters stay scoped. |
| XSS | Render untrusted text as text. Use reviewed context-aware sanitization for any approved rich content and deploy an appropriate Content Security Policy. Check notes, filenames, and exports for unsafe rendering. |
| CSRF | Protect cookie-authenticated and cookie-setting state changes with an approved CSRF mechanism and origin policy. Test allowed requests and rejection of missing or invalid protection. Use SameSite as defense in depth. |
| Broken access control, IDOR and BOLA | Enforce deny-by-default permission, object scope and field rules server-side. Test same-role cross-patient access, nested IDs, totals, downloads, exports, and stale grants. |
| JWT abuse and session hijacking | Use TLS, constrained signing and verification, secure cookies, rotation and revocation. Verify invalid claims, expiry, disabled users, and revocation after logout and role changes. |
| Insecure API access | Require TLS and protected routes by default. Use explicit public-route exceptions, a credential-compatible origin allowlist, Helmet headers, request limits, rate limits, and timeouts. Test preflight and denied origins without relying on CORS for authorization. |
| File upload and path traversal | Limit sizes and types, inspect signatures, quarantine pending scanning, generate private storage keys, and authorize serving. Reject unsafe paths and verify storage containment. Serve using safe download headers and test rejected and unauthorized files. |
| Command injection | Avoid shell invocation for application operations. For an approved subprocess use a fixed executable, structured arguments and validation, no shell expansion, and a restricted runtime identity. |
| Sensitive data exposure | Minimize returned fields, prevent sensitive caching where appropriate, redact logs, use safe errors with request IDs, and encrypt data and backups. Keep credentials in restricted environment configuration or secret storage and out of client bundles. |
| Mass assignment | Parse explicit create, update, and action fields. Protect server-owned roles, versions, prices, signing state, and audit fields. Verify extra input cannot mutate them. |
| SSRF | Avoid arbitrary URL fetching. For approved integrations, allowlist destinations and schemes, constrain outbound network access, block internal and metadata destinations, and verify resolved addresses and redirect targets. Apply time and response size limits. |

## Operations and release

The API returns a request ID and a fixed error envelope for malformed JSON, invalid path encoding, oversized JSON bodies, and unsupported JSON charsets or content encodings. Errors after response headers have been sent close the connection and log only the event and request ID.

- Separate application, migration, backup, and reporting privileges. Limit grants to required operations and restrict network access to PostgreSQL. Encrypt backups, restrict backup credentials and copies, and rehearse restoration under an authorized recovery plan.
- Record sensitive access and changes with actor, action, target reference, outcome, time, and request ID. Protect audit integrity and access. Keep audit logs free of raw record contents and credentials. Apply approved retention and incident response procedures.
- Require security-focused review for authentication, authorization, uploads, exports, audit, persistence, and sensitive data changes. Run defensive tests and dependency, secret, and applicable static scans in CI once CI exists. Continue scheduled review and scanning as dependencies and risks change.
- Block release on failed required security checks, unresolved critical security findings, or unresolved authorization, data-integrity, or clinical safety issues. Track findings with owners, severity, mitigation, and retest evidence. Describe residual risk and evidence honestly. Never claim complete absence of vulnerabilities.
