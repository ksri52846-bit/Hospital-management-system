# CarePlus

Module 01 establishes the React workspace, Express API and PostgreSQL identity foundation. Use synthetic accounts and a dedicated database.

## Local setup

### Linked synthetic demo

After migrations, use the existing local development configuration and the migration owner URL in the environment or `backend/.env.postgres-migration`. Run from the root in a development PowerShell terminal.

```powershell
$env:SYNTHETIC_SEED = 'yes'
npm.cmd run seed:demo -w backend
```

After the linked demo, use `npm.cmd run seed:demo -w backend -- --operations` with the same development settings to add five theatres, five scheduled procedures and five registered emergency cases with provisional patient identifiers. This step has its own completion marker. It leaves confirmation and triage pending.

For the local Doctor and Billing Staff portals, run `npm.cmd run seed:demo -w backend -- --portals` after the linked demo. This separate fixture expects one active, single-role account of each kind outside the original demo batch and a Doctor login without a profile. It creates a synthetic General Surgery profile and room, ten completed visits, draft notes, requested lab orders, unsigned prescription drafts without medication instructions, scheduled procedures and ten consultation bills with demo payments. Reports derive ten days of activity from visit dates and payment dates. The default report window still includes zero days. The `CAREPLUS_PORTALS_V1` audit marker prevents duplication.

This command targets only the local `careplus_dev` database. It inserts ten historical consultations, draft notes, requested tests, stock receipts, admissions, nurse shifts and paid demo bills. It adds ten doctors, ten nurses, one pharmacist and one billing staff account with independent random passwords that are never printed or saved in plaintext. Use the normal account management process for access. The administrator bootstrap is separate. An advisory lock and the transactional `CAREPLUS_DEMO_V1` completion audit prevent repeat insertion. Reruns preserve later edits and do not refresh dates or shifts.

### Single HTTPS listener for development

After configuring PostgreSQL and TLS below, stop the separate API and Vite terminals. Run **npm.cmd run local** from the root. Open the printed origin with /login, for example https://127.0.0.1:3001/login when PORT is 3001. Use that exact host for authentication. This command builds frontend/dist-local with relative /api/v1 requests and starts the backend with its database check. Only this process uses the listener origin for CORS and authentication. No Vite proxy or hot reload runs. Restart the command after frontend edits. Production builds still use frontend/dist.

If the browser warns about an untrusted replacement certificate, stop before entering credentials and resolve trust with the local administrator. This mode removes the proxy hop and still requires browser trust.

For the default CarePlus CA, run `node --use-system-ca check-local-tls.mjs 3001` from the root to check the local signing chain, login page and signed-out API. Compare the printed CA fingerprint with the approved CA record before any import. Only trust a development CA whose signing key is controlled by you or your administrator. Windows root trust extends beyond CarePlus. Never import an interception certificate marked Untrusted Root.

To run the optional local regression after building, use PowerShell from the root with the default CarePlus CA and loopback careplus_dev database. The test uses connection-private temporary tables and a verified TLS stream pair.

```powershell
Push-Location backend
try {
  $env:TEST_LOCAL_UI = '1'
  node --env-file=.env --test tests/local-ui.test.js
} finally {
  Remove-Item Env:TEST_LOCAL_UI
  Pop-Location
}
```

### Prerequisites

Install a supported Node.js LTS release compatible with Vite 7, npm, PostgreSQL 13 or newer, and a trusted localhost TLS certificate and private key. Work from the repository root in PowerShell.

```powershell
npm.cmd ci
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Generate the JWT key in a private terminal and place it in `backend/.env`. To provision a dedicated local database, run `psql -U postgres -d postgres` with your local PostgreSQL administrator account. Enter the following commands at the psql prompt.

```sql
CREATE ROLE careplus_owner LOGIN;
\password careplus_owner
CREATE ROLE careplus_app LOGIN;
\password careplus_app
CREATE DATABASE careplus_dev OWNER careplus_owner;
REVOKE CONNECT ON DATABASE careplus_dev FROM PUBLIC;
GRANT CONNECT ON DATABASE careplus_dev TO careplus_app;
\quit
```

In `backend/.env`, replace the password placeholders in `MIGRATION_DATABASE_URL` and `DATABASE_URL` with the URL-encoded passwords for `careplus_owner` and `careplus_app`, respectively. Both URLs point to `careplus_dev` on the local PostgreSQL instance. If you already have a `backend/.env`, merge the missing settings from the example and keep your existing secrets. The example includes settings for a disposable local demonstration. Measure bcrypt again on each deployment target. Configure `REMEMBER_SESSION_SECONDS` after approval. Refresh rotation preserves the original session expiry.

```powershell
npm.cmd run migrate
psql -h 127.0.0.1 -U careplus_owner -d careplus_dev -W -v ON_ERROR_STOP=1 -v runtime_role=careplus_app -f backend/src/db/runtime-grants.sql
```

Set `SYNTHETIC_SEED=yes`, a synthetic `SEED_ADMIN_EMAIL` and a locally chosen `SEED_ADMIN_PASSWORD` in `backend/.env`. Bootstrap the empty database once and remove the seed credentials afterward.

```powershell
npm.cmd run seed
```

To run the API with automatic restarts on code changes, run `npm.cmd run dev` from `backend` in place of `npm.cmd run api`.

On Windows, if you already have a portable PostgreSQL 17 installation and an initialized CarePlus development cluster at `backend/.env.postgres`, set `CAREPLUS_DEV_POSTGRES_EXE` in `backend/.env` to the full path to its `postgres.exe`. Both `npm.cmd run api` from the root and `npm.cmd run dev` from `backend` start that cluster when its loopback connection is refused and give it 60 seconds to become ready for the configured application role. On Windows the backend watcher monitors src and scripts, ignoring dependency changes. Each restart repeats the database check. If PostgreSQL stops while the API is idle, rerun the API command. Startup logs are in `backend/.env.postgres/careplus-startup.log`. For service-managed PostgreSQL, start the service before launching the API.

If a trusted CarePlus HTTPS API is already listening on port 3000, the backend startup commands check the configured portable PostgreSQL instance before reusing the API. Close any older HTTP API before starting the HTTPS API. To identify the process using port 3000, run `netstat -ano -p tcp | Select-String ':3000\s'` and inspect its PID with `Get-Process -Id <PID>`.

If port 3000 cannot be freed, use an available alternative port. For example, set `$env:PORT = '3001'` in the PowerShell terminal running `npm.cmd run api`, and set `$env:CAREPLUS_API_PORT = '3001'` in the separate terminal before starting `npm.cmd run dev:ui -w frontend`. Restart Vite if it already runs. The browser URL remains `https://localhost:5173`, and Vite still verifies the API certificate.

If the API reports a startup failure, check whether PostgreSQL accepts connections at the host and port in `backend/.env`. For the default local port on Windows, run `Get-Service -Name '*postgres*'` and `Test-NetConnection 127.0.0.1 -Port 5432`. If the service is stopped, start it in Windows Services. If you have no local PostgreSQL installation, install it and follow the database provisioning steps above. If the port is reachable, verify the runtime login with `psql -h 127.0.0.1 -p 5432 -U careplus_app -d careplus_dev -W -c "SELECT 1"`, adjusting the connection arguments to match your local setup. Then run `npm.cmd run api` again.

### Windows HTTPS setup

Use the Windows account that runs the browser and a supported Node.js LTS with `--use-system-ca`. Run commands from the project root. No administrator rights are required for the user store. Review the setup script before running it. The examples use a process-only RemoteSigned policy for locally authored scripts. Follow managed workstation policy if scripts are restricted.

#### Prepare the certificate files

The default Vite and Express listeners read the same server certificate and key. The setup script validates only these default paths under `frontend/.tls`.

| File | Required contents |
| --- | --- |
| `careplus-local-ca.pem` | One public, self-signed CarePlus Local TLS CA certificate, with CA signing permission and path length zero |
| `localhost.pem` | Current TLS server certificate issued directly by that CA, with DNS SAN localhost and IP SANs 127.0.0.1 and ::1 |
| `localhost-key.pem` | Matching local server private key |

On a new workstation obtain the public CA and its approved SHA-256 certificate fingerprint independently from your development CA owner. Generate a workstation-specific key and certificate signing request in a private, unsynced directory using your approved tooling. With OpenSSL available, the following creates a fresh directory and refuses to reuse it.

```powershell
$work = Join-Path $env:LOCALAPPDATA ("CarePlus-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work -ErrorAction Stop | Out-Null
openssl req -new -newkey rsa:3072 -noenc -keyout "$work\localhost-key.pem" -out "$work\localhost.csr" -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1" -addext "extendedKeyUsage=serverAuth"
```

Restrict the key directory to the developer. Send only the CSR to the approved CA owner for signing. Request the SANs and server authentication usage above. Never copy the CA private key to the project. Keep the server key out of sync services, shared folders and Git. For a synced workspace use an unsynced checkout for the default setup. Install files only into unused paths. For renewal stage and validate a new set separately before explicitly approving replacement. Do not mix a different issuer such as mkcert with this CA. If the approved issuer or fingerprint is unavailable, stop before trusting anything.

Existing custom deployments can still set both `CAREPLUS_TLS_CERT` and `CAREPLUS_TLS_KEY` in backend/.env and frontend/.env.local. Use absolute paths or paths relative to each workspace. Shell overrides take precedence. Check that these point to the validated files before relying on this setup.

#### Validate and optionally trust the CA

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Setup-CarePlusTls.ps1
```

This checks the files, key, signatures, validity, hostnames and exact certificate presence in both Windows root stores. A valid chain alone cannot prove who controls the CA. Compare the SHA-256 of the DER certificate with your independent record. Do not use a fingerprint copied solely from the output. Trust applies to all sites for this user. If approved and absent, run the following and type `TRUST CAREPLUS` only after reviewing the displayed fingerprint. Windows may also ask for confirmation.

```powershell
$approved = Read-Host 'Approved CA certificate SHA-256 from the issuer'
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Setup-CarePlusTls.ps1 -Import -ExpectedSha256 $approved
```

Only the verified public CA can be added to `Cert:\CurrentUser\Root`. A repeated run detects the existing certificate. To retire it, use certmgr.msc under the same account, verify the exact certificate in Trusted Root Certification Authorities and coordinate removal with the CA owner.

#### Verify the live listener

Restart the browser and stop old development servers. Run `npm.cmd run local` and open the exact printed origin with /login. From another terminal run `node --use-system-ca check-local-tls.mjs 3001` using the actual port. Expect the login page and a signed-out 401 UNAUTHENTICATED response from /api/v1/roles. Confirm the browser reports a valid connection before signing in.

For local development run `npm.cmd run dev` from the project root or frontend directory to start the API and frontend together. Keep the terminal open. Open https://localhost:5173. Both listeners require TLS 1.2 or later.

When starting Vite separately with npm.cmd run dev:ui -w frontend from the root, its proxy uses `CAREPLUS_API_PORT`, then `PORT` in `backend/.env`, then 3000. Use `CORS_ORIGIN=https://localhost:5173` for the API. During a restart the proxy waits up to nine seconds for the local port before forwarding authentication requests. If the API stays offline, start it with `npm.cmd run api` from the root and choose **Retry connection** on the login page.

- ECONNREFUSED means to check the configured port and server terminal.
- For a signature or trust error, compare the live browser issuer with the approved CA and check the Windows account, clock and configured paths. If Avast Web/Mail Shield Untrusted Root appears, stop and ask the workstation administrator to investigate interception. Never import that certificate or override the warning.
- If the CA is already present but the live check fails, repeating the import cannot fix a replacement certificate. The file check and live connection check cover different steps.

Running the default frontend dev command again reports the URL of the existing CarePlus Vite server when it recognizes that server on port 5173.

If Vite reports that port 5173 is already in use, run `netstat -ano -p tcp | Select-String ':5173\s'` and check the PID on the listening row with `Get-Process -Id <PID>`. If the existing HTTPS page shows the CarePlus sign-in screen and `https://localhost:5173/api/v1/roles` returns the CarePlus `401 UNAUTHENTICATED` response when signed out, use that frontend and keep the API running on port 3000. If the listener belongs to another application, check that an alternate port is free, set the API's `CORS_ORIGIN` to the matching HTTPS localhost origin, and start the frontend with the explicit port, for example `npm.cmd run dev:ui -w frontend -- --port 5174`.

For a local run of the built client, use the same certificate and running API, then run `npm.cmd run build` followed by `npm.cmd run preview`. Preview serves the built assets without running the development dependency optimizer.

### Production HTTPS

After deployment approval, point the public hostname at a TLS ingress with a browser-trusted public certificate. Set `NODE_ENV=production` and set Express `CORS_ORIGIN` to that exact HTTPS origin. Serve the built frontend and proxy `/api/v1` on the same hostname. Configure the ingress to verify the issuer and name on Express's private upstream certificate, and provision its PEM paths through `CAREPLUS_TLS_CERT` and `CAREPLUS_TLS_KEY`. Mount keys outside the web root with read access restricted to the service identity.

Express sends `Strict-Transport-Security: max-age=31536000` in production. Configure the ingress HTTPS virtual host to send the same header on frontend assets and error responses, and to emit one HSTS header per response. Keep HSTS scoped to the public host unless every subdomain has a reviewed HTTPS configuration. Configure a separate HTTP listener for redirection to the canonical HTTPS origin. Verify both public and upstream certificate chains, the redirect, HSTS, secure refresh cookies, and auth Origin checks. Use a single API process until the rate limiter has a shared store and a reviewed proxy policy. [Express TLS guidance](https://expressjs.com/en/advanced/best-practice-security/#use-tls)

## Verification commands

```powershell
npm.cmd run build
npm.cmd test
npm.cmd audit
```

The PostgreSQL integration suite requires a separate, empty, migrated localhost database named `careplus_test` or `careplus_test_<suffix>`. It creates synthetic rows. Use a fresh database on each run.

```powershell
$env:MIGRATION_DATABASE_URL = $env:CAREPLUS_TEST_OWNER_URL
npm.cmd run migrate
Remove-Item Env:MIGRATION_DATABASE_URL
$env:TEST_DATABASE_URL = $env:CAREPLUS_TEST_OWNER_URL
npm.cmd test
```

Set `CAREPLUS_TEST_OWNER_URL` privately to the disposable test database's URL. The integration test connects as owner for fixtures and audit assertions. Separately verify runtime grants with the configured application role.

For the single administrator HTTPS check, build the frontend and run the following in PowerShell from the project root. The test uses connection-private temporary tables and a synthetic password.

```powershell
Set-Location backend
$env:TEST_LOCAL_UI = '1'
node --env-file=.env --test tests/local-ui.test.js
Remove-Item Env:TEST_LOCAL_UI
Set-Location ..
```

## Module 01 policy and workflow

Start the local API with `npm.cmd run api` and, in a second terminal, start the frontend with `npm.cmd run dev:ui -w frontend`. Open `https://localhost:5173` with the trusted certificate described above. The frontend origin must match the API's `CORS_ORIGIN` exactly.

1. With both HTTPS servers running, open `https://localhost:5173/api/v1/roles` in a fresh browser session. A `401` response with code `UNAUTHENTICATED` confirms the frontend proxy reached Express. Resolve certificate warnings or an `API_UNAVAILABLE` response before testing credentials.
2. Open `https://localhost:5173/login`. Sign in with the active synthetic Super Admin account. Sign out first if another account is active. For recovery, see the [development password delivery settings](docs/modules/MODULE_01.md#development-password-delivery).
3. Confirm that a signed-out browser visiting `/register` returns to the common login page. As Super Admin, open **Users and roles** and add a synthetic staff account.
4. Assign an approved role and activate the account. Activation enables staff assignments without a password or invitation. Verify the staff member cannot sign in.
5. Reload /admin/dashboard, sign out, and reopen a protected URL. It should return to /login.

Use the common sign-in form with an active account and its assigned role. For Main Admin use the configured development recovery identity with Super Admin. Apply migration 015 with the existing migration owner and sign in again. It revokes prior Super Admin sessions. The dashboard links to the live directories and creation forms listed in [Module 01](docs/modules/MODULE_01.md#administrative-creation). Clinical examples remain read-only for Main Admin.

Super Admins can create inactive email-based staff records, assign staff roles, activate or deactivate accounts, and review permissions. Deactivation requires a constrained reason. Credential hashes remain server-side. Role and lifecycle changes serialize in PostgreSQL and verify the last-active-Super-Admin invariant before commit. A replay of a signed refresh credential revokes its session, so a concurrent refresh loser invalidates the winner and prompts a new sign-in.

Admin password-reset delivery requires an approved delivery contract. The forgot-password route returns 503 while delivery is unavailable. New staff records have no usable initial password. The reset redemption endpoint consumes valid seeded integration-test tokens atomically. Limited Hospital Administrator grants remain closed pending exact action, resource and field authorization. Remembered sessions require an approved lifetime and environment configuration.

See [Module 01](docs/modules/MODULE_01.md) and the [security policy](SECURITY.md) for the requirements and release gates.

## Module 02 workspace

Apply migration `002_scheduling.sql` through `npm.cmd run migrate` and rerun `backend/src/db/runtime-grants.sql` as the database owner on upgraded installations. Restart the API to pick up settings changes. Set `HOSPITAL_TIME_ZONE` in the backend environment to the hospital's IANA time zone for appointment-day counts. The default is `UTC`.

Main Admin can select an active Doctor account in Add doctor, publish a future slot, add a patient and book an appointment. The existing Hospital Administrator and Receptionist workflows remain available. See the [Module 02 contract](docs/modules/MODULE_02.md).
Development startup checks and the Vite API proxy verify the configured local server certificate directly. Restart both processes after changing certificates or backend environment settings. Browser trust still requires the localhost TLS setup below.

