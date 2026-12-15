# Module 01 · Platform, Authentication and Access Administration

Blueprint references: §§2.01–2.02 and 3–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Establish the React and Express application foundation, PostgreSQL connectivity, authentication, account lifecycle, role administration and common audit infrastructure. Authentication owns credentials, reset and session workflows. User & Role Management owns user identity, active status and grants. Domain services retain their resource and field policies and supply audit evidence for their actions.

## Functionalities and workflow

- **Authentication.** Sign in, maintain or refresh a session, sign out, request a password reset and redeem an expiring single-use token. Verify the password hash, issue credentials, authenticate live sessions, rotate on refresh and revoke on logout, reset, disablement or policy-changing grants. All active accounts can use authentication.
- **Users and roles.** Invite/create staff, assign authorized roles, activate or deactivate accounts, and review permissions. Super Admin manages identities and configuration. Hospital Administrator receives the limited grants in the role matrix. Audit changes and protect the last Super Admin under concurrent operations.
- **Shared platform.** Provide protected routing, UI primitives, environment validation, connection pooling, migration and synthetic seed conventions, request IDs, API responses and errors, permission middleware and restricted audit logging. Domain workflow decisions remain in domain services.

## Inputs, outputs and API requirements

Paths are relative to `/api/v1`.

| Method and path | Input | Output |
| --- | --- | --- |
| `POST /auth/login` | Email and password | Access JWT and session cookie |
| `POST /auth/refresh` | Refresh cookie and applicable CSRF evidence | Rotated credential and access JWT |
| `POST /auth/logout` | Session cookie and applicable CSRF evidence | 204 and session revocation |
| `POST /auth/forgot-password` | Email | Generic 202 for an accepted request, 503 when delivery is disabled |
| `POST /auth/reset-password` | Token and newPassword | 204 |
| `GET /roles` | Authorized admin context | Role list |
| `PUT /users/:id/roles` | User UUID, roleIds and current account version | Updated account. Missing or invalid versions return 422. A stale version returns 409 even for an unchanged role selection. Reload the account and review its current roles before resubmitting. |


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /users` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /users/:id` | Resource UUID | Scoped record |
| `POST /users` | Validated staff account fields | 201 scoped record |
| `PATCH /users/:id` | Allowed account fields and version | Updated scoped record |
| `POST /users/:id/actions` | Allowlisted account lifecycle action, version and reason where required | Scoped workflow result |


## Database requirements

- `users`: unique email, password hash and active flag. `roles`: unique name and JSONB permissions. `user_roles`: user and role FKs, unique pair.
- `sessions` and `reset_tokens`: user FK, unique hashed credential, expiry and nullable revocation or usage timestamp respectively.
- `audit_logs`: nullable actor FK, action, entity type, optional entity ID, request ID, outcome and optional constrained reason; creation time provides the event timestamp. Index by entity and time and restrict update/delete privileges.

## Frontend and backend requirements

Build the CarePlus shell, protected navigation, shared API client, auth and notification context, login with visibility toggle, remember-session control, reset link and shield motif. Provide live users/roles/active counts, user list, add-user dialog, permission review and scoped lifecycle controls. Keep the access token in memory, clear user-specific data on identity changes and handle refresh failure or revocation explicitly.

Use bcrypt with calibrated cost and explicit input-length handling. Validate JWT signature, allowed algorithm, issuer, audience, expiry and session binding, then check active status and current grants. Apply TLS, HttpOnly/Secure/SameSite refresh cookies, CSRF, generic auth and reset responses, and rate limits. Rotate atomically, detect reuse and prevent concurrent refresh from leaving parallel valid successors. Prevent self-escalation and audit grant changes, sensitive reads and denials without logging credentials or clinical data.

Local development uses HTTPS on both Vite (5173) and Express (configured PORT, default 3000). Vite forwards same-origin API requests to Express over verified TLS. The API grants credentialed CORS only to its configured HTTPS frontend origin. See the [localhost TLS setup](../../README.md#local-setup).

## Dependencies and verification

Foundation for Modules 02–08. Within this module, authentication consumes user status and grants, and account administration calls session revocation through a narrow interface. Verify wrong password, generic reset, invalid or expired tokens, reset reuse, refresh races, revoked sessions, brute-force throttling, duplicate email, forbidden assignment, disabled login and concurrent last-Super-Admin protection.

Remembered sessions require an explicitly configured lifetime. Limited Hospital Administrator grants remain closed pending approval. Gmail delivery requires separate development approval.

## Implementation notes

- Public staff registration is disabled. Old `/register` links redirect to sign-in. Same-origin POST requests to the retired `/api/v1/auth/register` endpoint return 404 and are audited without creating accounts.
- Super Admins onboard staff through Add User. Previously submitted pending accounts remain inactive until an administrator verifies identity, assigns an approved role and sets a password during first activation.

- Login accepts an optional boolean `remember` and returns `{ data: { accessToken, user, remembered } }`. When no remembered-session lifetime is configured, valid credentials still start a standard session. The user projection contains ID, email, role names and current permission codes. The API uses a secure, HttpOnly, SameSite=Strict refresh cookie scoped to `/api/v1/auth`. Auth POSTs require the configured HTTPS Origin and the `X-CarePlus-Request: 1` header. An authenticated refresh replay revokes the affected session, including a concurrent rotation winner.
- Add User creates an inactive account without a password. PATCH accepts email and the current version. Lifecycle actions are `activate` and `deactivate`. Deactivation accepts an audited reason code of `employment_ended`, `access_suspended` or `account_created_in_error`. Role changes and activation serialize on the existing PostgreSQL lock. Only active Super Admin accounts with a password count toward last-admin protection.
- Apply migration `012_staff_password_setup.sql` before running the new API. It permits a null password hash without modifying existing hashes. Deploy the version-aware client with the API. Keep the nullable column on rollback until all invited users have set passwords. Older accounts with a generated hash must use Forgot Password after activation because their hashes cannot be distinguished from user-chosen credentials.
- Local setup, separate PostgreSQL identities, runtime audit privileges and verification commands are in the [README](../../README.md).

## Development password delivery

Delivery is disabled by default. After owner approval, set `NODE_ENV=development`, `GMAIL_SMTP_APPROVED=true`, `GMAIL_SMTP_USER` and `GMAIL_SMTP_APP_PASSWORD` privately in `backend/.env`. Use an approved test sender and a Google app password. Never use a personal sign-in password. Confirm the HTTPS frontend origin in `CORS_ORIGIN` and restart the API. Local UI mode uses its own HTTPS origin. The adapter uses verified TLS to smtp.gmail.com on port 465. Set the flag to false and restart to disable it.

1. A Super Admin creates a synthetic staff account, assigns roles and activates it. Without delivery configuration the invitation attempt returns 503 and rolls back activation. With delivery enabled the transaction records a token digest and audit event. Email is attempted after commit. A failed SMTP attempt leaves the account active without a login credential, invalidates the link and reports the failure. Use Forgot Password to retry.
2. Open the invitation link on a device that can reach the configured frontend. The form keeps the token in memory and clears the URL fragment. If you reload before submitting, reopen the original link. Set and confirm a password, then use **Back to Login** to start a fresh browser session. Try the original link again and verify rejection.
3. Forgot Password accepts an email and returns the same response for eligible and ineligible accounts. An accepted request does not guarantee delivery. Development delivery runs in process without a persistent retry queue. Request another link if interrupted. Only the latest link is valid. Each link uses a random 32-byte token in the URL fragment, expires after 15 minutes and is consumed once. Password changes revoke existing sessions.
4. Open the same staff account in two independent Super Admin sessions. Save different roles from the same version. Expect one success and one 409. Refresh to review the saved roles.

Addresses ending in `.example` are synthetic and cannot receive public email. The seed command only initializes an empty database.

## Local activation for the Module 3 test Doctor

The command covers only the previously registered, pending synthetic Doctor with ID beginning `e8b7fdbc`. It accepts no target arguments. It cannot activate the separate invitation-only Doctor or other staff. It requires local development settings, a trusted CarePlus loopback API and the current Super Admin password. Use the ordinary API mode (`npm.cmd run api`) with the frontend origin configured in the backend.

From a fresh PowerShell window in the project root on the development machine, run

```powershell
if (-not (Test-Path Env:NODE_ENV)) { $env:NODE_ENV = 'development' }
npm.cmd run activate:doctor -w backend
```

Enter the current password for `admin@careplus.example`. Verify the Doctor email shown locally, type `ACTIVATE` and enter a distinct Doctor password twice. All input is hidden. Ctrl+C at a prompt cancels. No password or access token belongs in shell arguments. If the administrator login fails, stop and resolve administrator access first.

The command verifies the temporary session against the local database, reads the account through the API and submits the existing versioned activation action. The normal audit records identify the administrator and target. It signs out the temporary session afterward. If interrupted after submission, check account status before retrying. Sign in as the Doctor through `/login` to verify Medical records and Laboratory. This action creates no doctor profile, appointments or clinical records.

## Local development Super Admin recovery

Only an authorized database owner may recover the existing, active `admin@careplus.example` Super Admin on the synthetic development installation. This command is separate from the web API. Never label a production environment as development. Keep owner configuration private and inaccessible to the API process in deployments.

1. Start the local PostgreSQL server. Both `DATABASE_URL` and `MIGRATION_DATABASE_URL` must target `127.0.0.1:5432/careplus_dev` without URL options. The owner login must be distinct from the application login. The command reads the local backend environment and falls back to the existing private `backend/.env.postgres-migration` file for a missing or empty migration URL.
2. In a fresh interactive PowerShell window at the CarePlus project root, confirm this is your development installation. Run the following. Existing non-development settings cause the command to stop.

```powershell
if (-not (Test-Path Env:NODE_ENV)) { $env:NODE_ENV = 'development' }
npm.cmd run recover:admin -w backend
```

3. Enter the new password twice, pressing Enter after each entry. No characters appear. Follow the displayed minimum length and the 72-byte UTF-8 limit. Never put the password in command arguments, redirected input, logs or environment files. Press Ctrl+C at either prompt to cancel.
4. Expect **Password updated. Previous sessions and reset links revoked. Sign in again.** Close the recovery terminal. Open the local `/login` page in a private browser window, sign in with the new password and confirm the Super Admin dashboard opens.

The command checks database ownership and account eligibility again inside the write transaction. Concurrent changes abort recovery. It updates the bcrypt hash, account version and timestamp, revokes the target's sessions, invalidates its outstanding reset links and records a `DEV_DATABASE_OWNER` password reset audit event. No application user is credited as the operator. No account is created, reactivated or granted a role.

## Portal navigation

Password recovery uses the same account eligibility check as sign-in at both request and redemption. It requires configured email delivery. Resetting a password revokes existing sessions without changing roles.

- Super Admin can browse read-only examples from the admin dashboard and directory sidebar for screens without live read permission. The eye icon identifies previews. They use local fictional rows, never mount the live page and make no clinical API requests. Existing read permissions take precedence.

- Signed-out visitors use `/login`. The root page and old bookmarks at `/user/login`, `/admin/login` and `/staff/login` lead to this common form. The URL never assigns a role.
- The common login offers Doctor and Staff. Direct dashboard links preserve the selection through sign-in. Doctors use /doctor/dashboard. Hospital Administrator, Receptionist, Laboratory Technician, Pharmacist and Billing Staff use /staff/dashboard.
- Nurse and Patient portal routes and the old /user/dashboard alias have been retired. Accounts with only those roles can sign out and switch accounts. The patient registry, nursing roster, existing roles and API permissions are unchanged.
- Main Admin retains /admin/dashboard and existing previews. Without a selection, Main Admin takes priority, then the first assigned portal in card order. Use Portals to switch. Module links follow current permissions.
- The portals share the host's existing session, refresh cookie and logout. Portal routes restrict navigation while existing API handlers enforce action, resource and field access. The authenticated identity provides read-only account details. Self-service profile writes and an administrative audit-read endpoint require approved contracts.


## Administrative creation

The owner approved Main Admin creation and live record lists for administrative workflows. Migration 015 extends the existing Super Admin permissions. Sign-in still requires the designated Main Admin identity for that role. The migration locks account changes, records the grant, and revokes affected sessions in the same transaction. Sign in again after migration. No account password or role assignment changes.

| Area | Main Admin access | Boundaries |
| --- | --- | --- |
| Users | Existing staff account creation and role management | Existing activation and self-protection rules |
| Scheduling | Register patients, create doctor profiles, publish slots and book appointments | Scoped lists, no patient contact details in returned rows |
| Wards and roster | Create wards, beds, nurse profiles and shifts | No admission decisions or changes to existing assignments |
| Theatre and emergency | Schedule surgeries and register arrivals | No clinician confirmation, triage, clinical notes or acuity |
| Pharmacy | Create catalog entries and read balances | No batch receipt, stock changes or dispensing |
| Finance | Create and view bill drafts and view bills | No item changes, issue, reconciliation or payments |
| Clinical | Read-only examples for notes, orders and prescriptions | Authorized clinicians use their own workspace for creation |
| Reports | Existing aggregate reporting | No new export grants |

The dashboard derives shortcuts from the server permission set. Direct links use the same protected routes. Create requests keep the existing field allowlists, transaction locks and mandatory audit writes. To withdraw access, apply a reviewed forward migration removing only the added grants, recording the removal and revoking affected sessions. Keep created records and audit history.

