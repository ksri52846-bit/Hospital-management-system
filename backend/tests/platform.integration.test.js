import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:https'
import test from 'node:test'
import bcrypt from 'bcrypt'
import { localhostTls } from '../../localhost-tls.mjs'
import { createApp } from '../src/app.js'
import { createPool, transaction } from '../src/config/database.js'
import { hash, randomToken } from '../src/modules/authentication/credentials.js'
import { createAuth } from '../src/modules/authentication/service.js'
import { adminEmail } from '../src/modules/authentication/development-recovery.js'
import { activateDoctor, doctorId as pendingDoctorId } from '../scripts/doctor-activation.js'
import { changeRoles, getIdentity, insertUser } from '../src/modules/users/repository.js'
import { createWardNursing } from '../src/modules/ward-nursing/service.js'

const database = process.env.TEST_DATABASE_URL
test('REST workflows against isolated PostgreSQL', { skip: !database, timeout: 90000 }, async t => {
  const url = new URL(database)
  assert.match(url.pathname, /^\/careplus_test(?:_[a-z0-9]+)?$/)
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  const pool = createPool(database)
  t.after(() => pool.end())
  assert.equal((await pool.query('SELECT count(*)::int AS total FROM users')).rows[0].total, 0)
  const settings = {
    JWT_SECRET: randomToken(), JWT_ISSUER: 'careplus-integration', JWT_AUDIENCE: 'careplus-web',
    ACCESS_TOKEN_SECONDS: 60, SESSION_SECONDS: 120,
    CORS_ORIGIN: 'https://localhost:5173', BCRYPT_COST: 10, PASSWORD_MIN_LENGTH: 12,
  }
  const password = randomToken()
  const passwordHash = await bcrypt.hash(password, 10)
  const { rows } = await pool.query('SELECT id,name FROM roles')
  const roles = Object.fromEntries(rows.map(role => [role.name, role.id]))
  const fixture = (email, role, active = true) => transaction(pool, async client => {
    const { id } = await insertUser(client, email, passwordHash, active)
    await changeRoles(client, id, [roles[role]])
    return id
  })
  const secondEmail = 'second@example.invalid'
  const nurseEmail = 'nurse@example.invalid'
  const adminId = await fixture(adminEmail, 'Super Admin')
  const secondId = await fixture(secondEmail, 'Super Admin')
  const nurseId = await fixture(nurseEmail, 'Nurse')
  const operationsId = await fixture('operations@example.invalid', 'Hospital Administrator')
  await fixture('disabled@example.invalid', 'Nurse', false)
  const messages = []
  const app = await createApp({ pool, settings, deliver: async message => {
    messages.push(message)
    if (message.email === 'failed@example.invalid') throw new Error('Synthetic delivery failure')
  } })
  const useHttps = process.env.CAREPLUS_TEST_HTTPS === '1'
  const protocol = useHttps ? 'https' : 'http'
  const server = useHttps
    ? createServer(localhostTls(process.env, process.cwd()), app).listen(0, '127.0.0.1')
    : app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))

  function call(path, { method = 'GET', body, token, cookie, csrf = true, headers } = {}) {
    return fetch(`${protocol}://127.0.0.1:${server.address().port}/api/v1${path}`, {
      method, signal: AbortSignal.timeout(15000), headers: {
        Connection: 'close',
        Origin: settings.CORS_ORIGIN, ...(csrf ? { 'X-CarePlus-Request': '1' } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      }, body: body ? JSON.stringify(body) : undefined,
    }).catch(cause => { throw new Error(`${method} ${path} failed`, { cause }) })
  }
  async function login(email) {
    const response = await call('/auth/login', { method: 'POST', body: { email, password } })
    assert.equal(response.status, 200)
    const cookieHeader = response.headers.get('set-cookie')
    assert.match(cookieHeader, /HttpOnly; Secure; SameSite=Strict/)
    return { token: (await response.json()).data.accessToken, cookie: cookieHeader.split(';')[0] }
  }

  const preflight = await call('/prescriptions/' + randomUUID() + '/actions', {
    method: 'OPTIONS', headers: {
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type,idempotency-key,x-careplus-request',
    },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), settings.CORS_ORIGIN)
  assert.match(preflight.headers.get('access-control-allow-headers'), /\bIdempotency-Key\b/i)
  const standardSession = await call('/auth/login', { method: 'POST', body: { email: adminEmail, password, remember: true } })
  assert.equal(standardSession.status, 200)
  const fallbackCookie = standardSession.headers.get('set-cookie')
  assert.equal(/expires=|max-age=/i.test(fallbackCookie), false)
  assert.equal((await standardSession.json()).data.remembered, false)
  assert.equal((await call('/auth/logout', { method: 'POST', cookie: fallbackCookie.split(';')[0] })).status, 204)
  assert.equal((await call('/users')).status, 401)
  assert.equal((await call('/auth/login', { method: 'POST', body: { email: adminEmail, password: 'wrong' } })).status, 401)
  assert.equal((await call('/auth/login', { method: 'POST', body: { email: 'disabled@example.invalid', password } })).status, 401)
  const admin = await login(adminEmail)
  const second = await login(secondEmail)
  const nurse = await login(nurseEmail)
  const hospitalAdmin = await login('operations@example.invalid')
  const get = (path, actor = admin) => call(path, { token: actor.token })
  const write = (path, method, body, actor = admin) => call(path, { token: actor.token, method, body })
  assert.equal((await get('/users', nurse)).status, 403)
  await t.test('Public staff registration is closed and existing pending accounts still require approval', async () => {
    const input = { fullName: 'Synthetic New Staff', email: 'registrant@example.invalid', password, confirmPassword: password }
    const submit = (body, csrf) => call('/auth/register', { method: 'POST', body, csrf })
    assert.equal((await submit(input, false)).status, 403)
    const foreignOrigin = await call('/auth/register', { method: 'POST', body: input, headers: { Origin: 'https://foreign.example.invalid' } })
    assert.equal(foreignOrigin.status, 403)
    assert.equal(foreignOrigin.headers.get('access-control-allow-origin'), null)
    const response = await submit(input)
    assert.equal(response.status, 404)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.equal((await pool.query('SELECT 1 FROM users WHERE email=$1', [input.email])).rowCount, 0)
    assert.equal((await pool.query("SELECT 1 FROM audit_logs WHERE action='auth.register' AND outcome='denied' AND request_id=$1",
      [response.headers.get('x-request-id')])).rowCount, 1)
    const record = await insertUser(pool, input.email, passwordHash, false, { fullName: input.fullName, pendingRegistration: true })
    assert.equal((await call('/auth/login', { method: 'POST', body: { email: input.email, password } })).status, 401)
    const path = '/users/' + record.id
    const assigned = await write(path + '/roles', 'PUT', { roleIds: [roles.Receptionist], version: 1 })
    assert.equal(assigned.status, 200)
    const { data: account } = await assigned.json()
    const activation = { action: 'activate', version: account.version }
    assert.equal(account.pendingRegistration, true)
    assert.equal((await write(path + '/actions', 'POST', activation)).status, 422)
    const newPassword = randomToken()
    assert.equal((await write(path + '/actions', 'POST', { ...activation, newPassword: 'short' })).status, 422)
    assert.equal((await write(path + '/actions', 'POST', { ...activation, newPassword }, nurse)).status, 403)
    assert.equal((await write(path + '/actions', 'POST', { ...activation, newPassword })).status, 200)
    const rejected = await call('/auth/login', { method: 'POST', body: { email: input.email, password } })
    assert.equal(rejected.status, 401)
    assert.match((await rejected.json()).error.message, /Check your email and password/)
    const approvedLogin = await call('/auth/login', { method: 'POST', body: { email: input.email, password: newPassword } })
    assert.equal(approvedLogin.status, 200)
    const newStaff = { token: (await approvedLogin.json()).data.accessToken, cookie: approvedLogin.headers.get('set-cookie').split(';')[0] }
    const allowed = await call('/auth/refresh', { method: 'POST', cookie: newStaff.cookie })
    assert.equal(allowed.status, 200)
    const refreshedCookie = allowed.headers.get('set-cookie').split(';')[0]
    assert.equal((await get('/users', newStaff)).status, 403)
    assert.equal((await call('/auth/logout', { method: 'POST', cookie: refreshedCookie })).status, 204)
  })
  assert.equal((await get('/users', hospitalAdmin)).status, 403)
  assert.equal((await write('/users/' + nurseId + '/roles', 'PUT', { roleIds: [roles['Super Admin']], version: 1 }, nurse)).status, 403)
  assert.equal((await write('/users/' + adminId + '/roles', 'PUT', { roleIds: [roles['Nurse']], version: 1 })).status, 403)
  const listing = await get('/users?limit=1&status=active')
  assert.equal(listing.status, 200)
  const page = await listing.json()
  assert.equal(page.meta.total, 5)
  await t.test('development activation changes only the approved pending Doctor and audits the verified administrator', async () => {
    const email = 'pending-doctor@example.invalid'
    await pool.query('INSERT INTO users(id,email,password_hash,active,pending_staff_activation) VALUES ($1,$2,$3,false,true)',
      [pendingDoctorId, email, passwordHash])
    await changeRoles(pool, pendingDoctorId, [roles.Doctor])
    const otherAccounts = async () => (await pool.query(
      'SELECT id,active,version,pending_staff_activation FROM users WHERE id<>$1 ORDER BY id', [pendingDoctorId])).rows
    const before = await otherAccounts()
    const grants = async () => (await pool.query('SELECT user_id,role_id FROM user_roles ORDER BY user_id,role_id')).rows
    const beforeGrants = await grants()
    const next = randomToken()
    const answers = [password, 'ACTIVATE', next, next]
    const auth = await createAuth({ pool, settings, identities: { getIdentity } })
    let temporaryToken
    await activateDoctor({
      minimum: settings.PASSWORD_MIN_LENGTH,
      ask: async () => answers.shift(),
      verifySession: token => {
        temporaryToken = token
        return auth.authenticate('Bearer ' + token)
      },
      api: async (path, { body, accessToken, cookie }) => {
        const response = await call(path, { method: body ? 'POST' : 'GET', token: accessToken, body, cookie })
        assert.ok(response.ok)
        if (response.status === 204) return
        return { data: (await response.json()).data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
      },
    })
    assert.deepEqual(await otherAccounts(), before)
    assert.deepEqual(await grants(), beforeGrants)
    assert.equal((await get('/roles', { token: temporaryToken })).status, 401)
    const signedIn = await call('/auth/login', { method: 'POST', body: { email, password: next } })
    assert.equal(signedIn.status, 200)
    const { user } = (await signedIn.json()).data
    assert.deepEqual(user.roles, ['Doctor'])
    assert.ok(user.permissions.includes('records.read') && user.permissions.includes('lab-orders.read'))
    assert.equal((await pool.query("SELECT 1 FROM audit_logs WHERE action='users.activate' AND actor_id=$1 AND entity_id=$2 AND outcome='allowed'",
      [adminId, pendingDoctorId])).rowCount, 1)
  })
  assert.equal(page.data.length, 1)
  assert.equal(Object.hasOwn(page.data[0], 'password_hash'), false)
  const created = await write('/users', 'POST', { email: 'new@example.invalid' })
  assert.equal(created.status, 201)
  const { data: account } = await created.json()
  assert.equal(account.active, false)
  assert.equal((await pool.query('SELECT password_hash FROM users WHERE id=$1', [account.id])).rows[0].password_hash, null)
  assert.equal((await write('/users', 'POST', { email: 'NEW@example.invalid' })).status, 409)
  assert.equal((await write('/users/' + account.id, 'PATCH', { email: 'updated@example.invalid', version: account.version + 1 })).status, 409)
  const rolePath = '/users/' + account.id + '/roles'
  assert.equal((await write(rolePath, 'PUT', { roleIds: [roles.Nurse] })).status, 422)
  const choices = [roles.Nurse, roles.Doctor]
  const roleChanges = await Promise.all([admin, second].map((actor, index) =>
    write(rolePath, 'PUT', { roleIds: [choices[index]], version: account.version }, actor)))
  assert.deepEqual(roleChanges.map(response => response.status).sort(), [200, 409])
  const winnerIndex = roleChanges.findIndex(response => response.status === 200)
  assert.match((await roleChanges[1 - winnerIndex].json()).error.message, /account changed/i)
  const { data: withRole } = await (await get('/users/' + account.id)).json()
  assert.equal(withRole.version, account.version + 1)
  assert.deepEqual(withRole.roles.map(role => role.id), [choices[winnerIndex]])
  assert.equal((await write(rolePath, 'PUT', { roleIds: [choices[winnerIndex]], version: account.version })).status, 409)
  const updated = await write('/users/' + account.id, 'PATCH', { email: 'updated@example.invalid', version: withRole.version })
  assert.equal(updated.status, 200)
  const { data: revised } = await updated.json()
  const activated = await write('/users/' + account.id + '/actions', 'POST', { action: 'activate', version: revised.version })
  assert.equal(activated.status, 200)
  assert.equal((await activated.json()).data.active, true)
  await t.test('invitation, password setup, login and single-use recovery over the same endpoint', async () => {
    const email = revised.email
    const signIn = password => call('/auth/login', { method: 'POST', body: { email, password } })
    const forgot = email => call('/auth/forgot-password', { method: 'POST', body: { email } })
    const save = (token, newPassword) => call('/auth/reset-password', { method: 'POST', body: { token, newPassword } })
    const tokenFrom = message => {
      const url = new URL(message.link)
      assert.equal(url.origin + url.pathname, settings.CORS_ORIGIN + '/reset-password')
      assert.equal(url.search, '')
      assert.equal(message.email, email)
      return new URLSearchParams(url.hash.slice(1)).get('token')
    }
    assert.equal(messages.length, 1)
    assert.equal(messages[0].invitation, true)
    const invite = tokenFrom(messages[0])
    const first = randomToken()
    assert.equal((await signIn(first)).status, 401)
    assert.equal((await save(invite, first)).status, 204)
    assert.equal((await save(invite, first)).status, 422)
    assert.equal((await signIn(first)).status, 200)
    const unknown = await forgot('unknown@example.invalid')
    assert.equal(unknown.status, 202)
    assert.equal(messages.length, 1)
    const known = await forgot(email)
    assert.equal(known.status, 202)
    assert.deepEqual(await known.json(), await unknown.json())
    assert.equal(messages[1].invitation, false)
    const reset = tokenFrom(messages[1])
    const row = (await pool.query(`SELECT token_hash,expires_at>now() AND expires_at<=now()+interval '15 minutes' AS valid
      FROM reset_tokens WHERE user_id=$1 AND used_at IS NULL`, [account.id])).rows[0]
    assert.equal(row.token_hash, hash(reset))
    assert.equal(row.valid, true)
    const next = randomToken()
    const results = await Promise.all([save(reset, next), save(reset, next)])
    assert.deepEqual(results.map(result => result.status).sort(), [204, 422])
    assert.equal((await signIn(first)).status, 401)
    assert.equal((await signIn(next)).status, 200)
  })
  await t.test('failed invitation delivery invalidates its token', async () => {
    const { data: user } = await (await write('/users', 'POST', { email: 'failed@example.invalid' })).json()
    const path = '/users/' + user.id
    const { data: staff } = await (await write(path + '/roles', 'PUT', { roleIds: [roles.Nurse], version: user.version })).json()
    const result = await write(path + '/actions', 'POST', { action: 'activate', version: staff.version })
    assert.equal(result.status, 503)
    assert.equal((await result.json()).error.code, 'INVITATION_FAILED')
    assert.equal((await pool.query('SELECT 1 FROM reset_tokens WHERE user_id=$1 AND used_at IS NULL', [user.id])).rowCount, 0)
  })

  const refreshRequest = options => call('/auth/refresh', { method: 'POST', cookie: nurse.cookie, ...options })
  assert.equal((await refreshRequest({ csrf: false })).status, 403)
  const race = await Promise.all([refreshRequest(), refreshRequest()])
  assert.deepEqual(race.map(response => response.status).sort(), [200, 401])
  const winner = race.find(response => response.status === 200)
  assert.equal((await get('/roles', { token: (await winner.json()).data.accessToken })).status, 401)
  const recovery = await login(nurseEmail)
  assert.equal((await call('/auth/logout', { method: 'POST', cookie: recovery.cookie })).status, 204)
  assert.equal((await get('/roles', recovery)).status, 401)

  const beforeGrant = await login(nurseEmail)
  assert.equal((await write('/users/' + nurseId + '/roles', 'PUT', { roleIds: [roles.Doctor], version: 1 })).status, 200)
  assert.equal((await get('/roles', beforeGrant)).status, 401)
  const beforeReset = await login(nurseEmail)
  const reset = randomToken()
  const expired = randomToken()
  await pool.query("INSERT INTO reset_tokens(user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '5 minutes'),($1,$3,now()-interval '1 second')",
    [nurseId, hash(reset), hash(expired)])
  const redeem = token => call('/auth/reset-password', { method: 'POST', body: { token, newPassword: randomToken() } })
  assert.equal((await redeem(randomToken())).status, 422)
  assert.equal((await redeem(expired)).status, 422)
  assert.equal((await redeem(reset)).status, 204)
  assert.equal((await get('/roles', beforeReset)).status, 401)
  assert.equal((await redeem(reset)).status, 422)

  await t.test('Billing scope, payment replay, concurrency and audit rollback', async () => {
    await fixture('billing@example.invalid', 'Billing Staff')
    await fixture('cashier@example.invalid', 'Billing Staff')
    const owner = await fixture('billed@example.invalid', 'Patient')
    const staff = await login('billing@example.invalid')
    const cashier = await login('cashier@example.invalid')
    const self = await login('billed@example.invalid')
    const { rows: [person, other] } = await pool.query(
      "INSERT INTO patients(full_name,user_id) VALUES ('Billing example',$1),('Other example',NULL) RETURNING id", [owner])
    const post = (path, body, actor = staff) => write(path, 'POST', body, actor)
    const data = async (response, status = 201) => {
      assert.equal(response.status, status)
      return (await response.json()).data
    }
    assert.equal((await get('/bills')).status, 403)
    assert.equal((await post('/bills', { patientId: person.id }, self)).status, 403)
    assert.equal((await post('/bills', { patientId: person.id, total: 1 })).status, 422)
    const create = async patientId => '/bills/' + (await data(await post('/bills', { patientId }))).id
    const path = await create(person.id)
    const hidden = await create(other.id)
    const line = { description: 'Service', quantity: 2, unitPrice: '5.05', version: 1 }
    const action = (action, version) => ({ action, version })
    assert.equal((await get(path, self)).status, 404)
    assert.equal((await post(path + '/actions', action('issue', 1))).status, 422)
    for (const target of [path, hidden]) {
      const draft = await data(await post(target + '/items', line))
      assert.equal(draft.total, '10.10')
      assert.equal((await post(target + '/items', line)).status, 409)
      await data(await write(target, 'PATCH', { ...line, itemId: draft.items[0].id, version: 2 }, staff), 200)
      await data(await post(target + '/actions', action('issue', 3)), 200)
    }
    assert.equal((await get(hidden, self)).status, 404)
    const list = await (await get('/bills', self)).json()
    assert.equal(list.meta.total, 1)
    assert.equal(list.meta.amounts.pending, '10.10')
    const pay = (body, actor) => post(path + '/payments', body, actor)
    const payment = { idempotencyKey: randomUUID(), method: 'demo', amount: '6.00' }
    assert.equal((await pay(payment, hospitalAdmin)).status, 403)
    const attempts = await Promise.all([pay(payment), pay({ ...payment, idempotencyKey: randomUUID() }, cashier)])
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409])
    const final = { ...payment, amount: '4.10', idempotencyKey: randomUUID() }
    await pool.query("ALTER TABLE audit_logs ADD CONSTRAINT test_stop_payment CHECK (action <> 'bills.pay') NOT VALID")
    try {
      assert.equal((await pay(final)).status, 500)
    } finally {
      await pool.query('ALTER TABLE audit_logs DROP CONSTRAINT test_stop_payment')
    }
    assert.equal((await data(await get(path, staff), 200)).balance, '4.10')
    const receipt = await data(await pay(final))
    assert.deepEqual(await data(await pay(final)), receipt)
    assert.equal((await pay(final, cashier)).status, 409)
    assert.equal((await pay({ ...final, amount: '4.11' })).status, 409)
    const bill = await data(await get(path, self), 200)
    assert.equal(bill.receipts.length, 2)
    assert.equal(bill.receipts[0].actorId, undefined)
    assert.equal(bill.balance, '0.00')
    async function assertDenied(response, status, operation, reason) {
      assert.equal(response.status, status)
      const requestId = response.headers.get('x-request-id')
      const { rows } = await pool.query(`SELECT action, outcome, reason FROM audit_logs
        WHERE request_id=$1 AND entity_id=$2 AND entity_type='bill' AND actor_id IS NOT NULL`,
      [requestId, bill.id])
      assert.deepEqual(rows, [{ action: 'bills.' + operation, outcome: 'denied', reason }])
    }
    for (const actor of [staff, hospitalAdmin, self]) {
      for (const operation of ['refund', 'void']) {
        await assertDenied(await post(path + '/actions', action(operation, bill.version), actor),
          403, operation, 'FORBIDDEN')
      }
    }
    await assertDenied(await pay({ ...final, amount: '0.00' }), 422, 'pay', 'INVALID_INPUT')
    await assertDenied(await pay({ ...final, method: 'cash' }), 409, 'pay', 'CONFLICT')
    await assertDenied(await pay({ ...final, idempotencyKey: randomUUID() }), 409, 'pay', 'CONFLICT')
    await assertDenied(await post(path + '/actions', action('reconcile', bill.version - 1)),
      409, 'reconcile', 'CONFLICT')
    assert.deepEqual(await data(await get(path, self), 200), bill)
    await data(await post(path + '/actions', action('reconcile', bill.version)), 200)
    assert.deepEqual(await data(await pay(final)), receipt)
  })

  await t.test('Module 02 scope and atomic booking', async schedulingTest => {
    const doctorId = await fixture('doctor@example.invalid', 'Doctor')
    await fixture('reception@example.invalid', 'Receptionist')
    const selfId = await fixture('patient@example.invalid', 'Patient')
    const reception = await login('reception@example.invalid')
    const doctor = await login('doctor@example.invalid')
    const patient = await login('patient@example.invalid')
    const add = (path, body, actor) => write(path, 'POST', body, actor)
    const createdData = async response => {
      assert.equal(response.status, 201)
      return (await response.json()).data
    }
    assert.equal((await get('/patients', admin)).status, 200)
    assert.equal((await add('/patients', { fullName: 'Invalid date', birthDate: '2023-02-29' }, reception)).status, 422)
    const person = await createdData(await add('/patients', { fullName: 'Synthetic Patient', phone: '+123456789' }, reception))
    const other = await createdData(await add('/patients', { fullName: 'Other Synthetic Patient' }, reception))
    assert.notEqual(person.patientNo, other.patientNo)
    await pool.query('UPDATE patients SET user_id = $1 WHERE id = $2', [selfId, person.id])
    assert.equal((await get('/patients/' + other.id, patient)).status, 404)
    assert.equal((await (await get('/patients', patient)).json()).meta.total, 1)
    assert.equal((await (await get('/patients/' + person.id, hospitalAdmin)).json()).data.phone, undefined)
    assert.equal((await write('/patients/' + person.id, 'PATCH', { fullName: 'Stale', version: 99 }, reception)).status, 409)
    assert.equal((await write('/patients/' + person.id, 'PATCH', { phone: '+987654321', version: person.version }, reception)).status, 422)
    assert.equal((await write('/patients/' + person.id, 'PATCH', { fullName: 'Updated Synthetic Patient', birthDate: '2000-02-29', version: person.version }, reception)).status, 200)
    const profileInput = { userId: doctorId, registrationNo: 'TEST-DOCTOR-1', specialty: 'General practice' }
    const profile = await createdData(await add('/doctors', profileInput, hospitalAdmin))
    assert.equal((await add('/doctors', profileInput, hospitalAdmin)).status, 409)
    const slotPath = '/doctors/' + profile.id + '/slots'
    const future = Date.now() + 86400000
    const time = minutes => new Date(future + minutes * 60000).toISOString()
    const slotInput = { startsAt: time(0), endsAt: time(30) }
    const publication = await Promise.all([add(slotPath, slotInput, hospitalAdmin), add(slotPath, slotInput, hospitalAdmin)])
    assert.deepEqual(publication.map(response => response.status).sort(), [201, 409])
    const slot = await createdData(publication.find(response => response.status === 201))
    const replacement = await createdData(await add(slotPath, { startsAt: time(30), endsAt: time(60) }, hospitalAdmin))
    assert.equal((await add('/appointments', { patientId: other.id, slotId: slot.id }, patient)).status, 404)
    const input = { patientId: person.id, slotId: slot.id }
    const race = await Promise.all([add('/appointments', input, reception), add('/appointments', input, patient)])
    assert.deepEqual(race.map(response => response.status).sort(), [201, 409])
    assert.equal((await race.find(response => response.status === 409).json()).error.code, 'SLOT_UNAVAILABLE')
    const booking = await createdData(race.find(response => response.status === 201))
    const profilePath = '/doctors/' + profile.id
    const onLeave = { availability: 'on_leave', version: profile.version }
    assert.equal((await write(profilePath, 'PATCH', onLeave, hospitalAdmin)).status, 409)
    assert.deepEqual((await (await get(slotPath, reception)).json()).data.map(row => row.id), [replacement.id])
    const action = (id, body, actor) => add('/appointments/' + id + '/actions', body, actor)
    const occupied = await createdData(await add('/appointments', { patientId: other.id, slotId: replacement.id }, reception))
    assert.equal((await get('/appointments/' + occupied.id, patient)).status, 404)
    assert.equal((await action(booking.id, { action: 'reschedule', version: booking.version, slotId: replacement.id }, patient)).status, 409)
    assert.equal((await (await get('/appointments/' + booking.id, patient)).json()).data.status, 'booked')
    assert.equal((await action(occupied.id, { action: 'cancel', version: occupied.version, reason: 'patient_request' }, reception)).status, 200)
    const moved = await action(booking.id, { action: 'reschedule', version: booking.version, slotId: replacement.id }, patient)
    assert.equal(moved.status, 200)
    const next = (await moved.json()).data
    assert.equal((await (await get('/appointments/' + booking.id, patient)).json()).data.status, 'cancelled')
    assert.equal((await action(next.id, { action: 'complete', version: next.version }, doctor)).status, 422)
    const arrival = await action(next.id, { action: 'check_in', version: next.version }, reception)
    assert.equal(arrival.status, 200)
    const checkedIn = (await arrival.json()).data
    assert.equal((await action(next.id, { action: 'complete', version: checkedIn.version }, doctor)).status, 200)
    assert.equal((await pool.query("SELECT count(*)::int AS total FROM appointments WHERE slot_id=$1 AND status='completed'", [replacement.id])).rows[0].total, 1)
    assert.ok((await pool.query("SELECT 1 FROM audit_logs WHERE entity_type='appointment' AND action='appointments.complete' AND entity_id=$1", [next.id])).rowCount)
    await schedulingTest.test('Module 03 signing, release, amendment and order scope', async () => {
      await fixture('clinical-nurse@example.invalid', 'Nurse')
      const clinicalNurse = await login('clinical-nurse@example.invalid')
      const care = { patientId: person.id, doctorId: profile.id, appointmentId: next.id }
      const appointmentPath = '/appointments/' + next.id
      assert.equal((await (await get(appointmentPath, doctor)).json()).data.patientId, care.patientId)
      assert.equal((await (await get(appointmentPath, patient)).json()).data.patientId, undefined)
      assert.equal((await add('/medical-records', { ...care, patientId: other.id }, doctor)).status, 404)
      const record = await createdData(await add('/medical-records', { ...care, notes: 'Synthetic encounter' }, doctor))
      const path = '/medical-records/' + record.id
      assert.equal((await get(path, patient)).status, 404)
      assert.equal((await get(path, clinicalNurse)).status, 403)
      assert.equal((await add(path + '/actions', { action: 'release', version: record.version }, doctor)).status, 422)
      const sign = () => add(path + '/actions', { action: 'sign', version: record.version }, doctor)
      const signing = await Promise.all([sign(), sign()])
      assert.deepEqual(signing.map(result => result.status).sort(), [200, 409])
      const { data: signed } = await signing.find(result => result.ok).json()
      assert.equal((await write(path, 'PATCH', { notes: 'Changed', version: signed.version }, doctor)).status, 422)
      assert.equal((await get(path, patient)).status, 404)
      const release = await add(path + '/actions', { action: 'release', version: signed.version }, doctor)
      assert.equal(release.status, 200)
      const { data: released } = await release.json()
      assert.equal((await get(path, patient)).status, 200)
      const amend = () => add(path + '/actions', { action: 'amend', version: released.version, reason: 'Synthetic correction' }, doctor)
      const amendments = await Promise.all([amend(), amend()])
      assert.deepEqual(amendments.map(result => result.status).sort(), [200, 409])
      const { data: amended } = await amendments.find(result => result.ok).json()
      assert.equal(amended.previousRecordId, record.id)
      assert.equal((await get('/medical-records/' + amended.id, patient)).status, 404)
      assert.equal((await get(path + '/files', patient)).status, 200)
      assert.equal((await add(path + '/files', { file: 'synthetic' }, doctor)).status, 403)
      const { rows: [test] } = await pool.query("INSERT INTO lab_tests(code, name, price) VALUES ('SYN', 'Synthetic test', 1.25) RETURNING id")
      const order = { patientId: care.patientId, doctorId: care.doctorId, medicalRecordId: record.id, testId: test.id }
      const appointmentOrder = { ...care, testId: test.id }
      assert.equal((await add('/lab-orders', { ...appointmentOrder, patientId: other.id }, doctor)).status, 404)
      assert.equal((await add('/lab-orders', { ...appointmentOrder, medicalRecordId: record.id }, doctor)).status, 422)
      assert.equal((await add('/lab-orders', appointmentOrder, doctor)).status, 201)
      assert.equal((await add('/lab-orders', { ...order, testId: record.id }, doctor)).status, 422)
      const requested = await createdData(await add('/lab-orders', order, doctor))
      const orderPath = '/lab-orders/' + requested.id
      assert.equal((await get(orderPath, patient)).status, 404)
      assert.equal((await write(orderPath, 'PATCH', { result: '12', version: 1 }, doctor)).status, 403)
      assert.equal((await add(orderPath + '/actions', { action: 'release', version: 1 }, doctor)).status, 403)
      assert.equal((await add('/lab-tests', { code: 'OTHER', name: 'Synthetic', price: '1.00' }, doctor)).status, 403)
      const { data, meta } = await (await get('/medical-records?status=released', patient)).json()
      assert.deepEqual(data.map(row => row.id), [record.id])
      assert.equal(meta.total, 1)
    })
    await schedulingTest.test('Module 04 authorizes prescriptions and atomically dispenses earliest-expiring stock', async () => {
      await fixture('pharmacy@example.invalid', 'Pharmacist')
      const pharmacist = await login('pharmacy@example.invalid')
      await fixture('other-doctor@example.invalid', 'Doctor')
      const unrelatedDoctor = await login('other-doctor@example.invalid')
      const medicineFields = { sku: 'SYN-01', name: 'Synthetic medicine', category: 'Synthetic', reorderLevel: 2, unitPrice: '1.25' }
      assert.equal((await add('/medicines', medicineFields, doctor)).status, 403)
      const medicine = await createdData(await add('/medicines', medicineFields, pharmacist))
      const medicinePath = '/medicines/' + medicine.id
      assert.equal((await (await get('/medicines?status=out_of_stock', doctor)).json()).meta.total, 1)
      assert.equal((await (await get(medicinePath, hospitalAdmin)).json()).data.batches, undefined)
      assert.equal((await get('/medicines', patient)).status, 403)
      const receive = (batchNo, expiryDate, quantity) => add(medicinePath + '/batches', { batchNo, expiryDate, quantity }, pharmacist)
      assert.equal((await receive('expired', '2000-01-01', 10)).status, 422)
      const receipt = await createdData(await receive('early', '2099-01-01', 2))
      assert.equal(receipt.availableQuantity, '2')
      await createdData(await receive('later', '2099-02-01', 3))
      await pool.query(`WITH batch AS (
        INSERT INTO medicine_batches(medicine_id, batch_no, expiry_date, quantity)
        VALUES ($1,'previously received','2000-01-01',20) RETURNING id
      ) INSERT INTO stock_movements(batch_id, delta, reason, actor_user_id)
        SELECT id, 20, 'receipt', (SELECT id FROM users WHERE email = 'pharmacy@example.invalid') FROM batch`, [medicine.id])

      const record = await createdData(await add('/medical-records', {
        patientId: person.id, doctorId: profile.id, appointmentId: next.id, notes: 'Synthetic prescription encounter',
      }, doctor))
      const item = { medicineId: medicine.id, dose: 'Test dose', frequency: 'Test frequency', duration: 'Test duration', quantity: 4 }
      const prescription = { recordId: record.id, doctorId: profile.id }
      assert.equal((await add('/prescriptions', prescription, unrelatedDoctor)).status, 404)
      assert.equal((await add('/prescriptions', { ...prescription, items: [{ ...item, quantity: 0 }] }, doctor)).status, 422)
      const draft = await createdData(await add('/prescriptions', prescription, doctor))
      const draftPath = '/prescriptions/' + draft.id
      assert.equal((await get(draftPath, pharmacist)).status, 404)
      assert.equal((await get(draftPath, unrelatedDoctor)).status, 404)
      assert.equal((await get(draftPath, patient)).status, 403)
      assert.equal((await (await get('/prescriptions', unrelatedDoctor)).json()).meta.total, 0)
      const dispense = (id, version, key = randomUUID()) => call('/prescriptions/' + id + '/actions', {
        method: 'POST', body: { action: 'dispense', version }, token: pharmacist.token, headers: { 'Idempotency-Key': key },
      })
      assert.equal((await dispense(draft.id, draft.version)).status, 404)
      assert.equal((await add(draftPath + '/actions', { action: 'sign', version: draft.version }, doctor)).status, 422)
      const withItem = await createdData(await add(draftPath + '/items', { ...item, version: draft.version }, doctor))
      assert.equal((await write(draftPath, 'PATCH', { items: [item], version: draft.version }, doctor)).status, 409)
      async function sign(record) {
        const response = await add('/prescriptions/' + record.id + '/actions', { action: 'sign', version: record.version }, doctor)
        assert.equal(response.status, 200)
        return (await response.json()).data
      }
      const first = await sign(withItem)
      const second = await sign(await createdData(await add('/prescriptions', { ...prescription, items: [item] }, doctor)))
      assert.equal((await write(draftPath, 'PATCH', { version: first.version, items: [] }, doctor)).status, 422)
      const projection = (await (await get(draftPath, pharmacist)).json()).data
      assert.equal(projection.recordId, undefined)
      assert.equal(projection.doctorId, undefined)
      assert.equal(projection.items[0].quantity, 4)
      const requests = [first, second].map(entry => ({ entry, key: randomUUID() }))
      const outcomes = await Promise.all(requests.map(({ entry, key }) => dispense(entry.id, entry.version, key)))
      assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409])
      const { entry: winner, key } = requests[outcomes.findIndex(result => result.ok)]
      const loser = winner.id === first.id ? second : first
      assert.equal((await dispense(winner.id, winner.version, key)).status, 200)
      assert.equal((await dispense(winner.id, winner.version)).status, 409)
      assert.equal((await (await get('/prescriptions/' + loser.id, pharmacist)).json()).data.status, 'signed')
      const { rows: batches } = await pool.query(`SELECT b.batch_no, b.quantity, sum(s.delta)::integer AS ledger,
        count(*) FILTER (WHERE s.reason = 'dispense')::int AS dispenses
        FROM medicine_batches b JOIN stock_movements s ON s.batch_id = b.id
        WHERE b.medicine_id = $1 GROUP BY b.id ORDER BY b.expiry_date`, [medicine.id])
      assert.deepEqual(batches.map(row => [row.batch_no, row.quantity, row.ledger, row.dispenses]),
        [['previously received', 20, 20, 0], ['early', 0, 0, 1], ['later', 1, 1, 1]])
      assert.equal((await pool.query("SELECT 1 FROM audit_logs WHERE action = 'prescriptions.dispense' AND entity_id = $1 AND outcome = 'allowed'", [winner.id])).rowCount, 1)
      const scopedList = async (path, actor) => (await (await get(path, actor)).json()).meta
      const signedOnly = await scopedList('/prescriptions?status=signed', pharmacist)
      assert.equal(signedOnly.total, 1)
      assert.equal(signedOnly.counts.dispensed, 1)
      assert.equal((await scopedList('/prescriptions', unrelatedDoctor)).counts.dispensed, 0)

      const { rows: [expiry] } = await pool.query(`SELECT
        ((statement_timestamp() AT TIME ZONE 'UTC')::date + 30)::text AS inside,
        ((statement_timestamp() AT TIME ZONE 'UTC')::date + 31)::text AS outside`)
      await createdData(await receive('expires within window', expiry.inside, 1))
      const batchDetail = await createdData(await receive('expires outside window', expiry.outside, 1))
      const batchStatus = Object.fromEntries(batchDetail.batches.map(batch => [batch.batchNo, batch.status]))
      assert.equal(batchStatus['previously received'], 'expired')
      assert.equal(batchStatus.early, 'depleted')
      assert.equal(batchStatus['expires within window'], 'expiring')
      assert.equal(batchStatus['expires outside window'], 'available')
      assert.equal((await scopedList('/medicines?search=unmatched', pharmacist)).counts.expiringBatches, 1)
      assert.equal((await scopedList('/medicines', hospitalAdmin)).counts.expiringBatches, undefined)
      const cancelPath = '/prescriptions/' + loser.id + '/actions'
      assert.equal((await add(cancelPath, { action: 'cancel', version: loser.version }, doctor)).status, 422)
      assert.equal((await add(cancelPath, { action: 'cancel', version: loser.version, reason: 'Synthetic cancellation' }, doctor)).status, 200)
    })
    assert.equal((await write(profilePath, 'PATCH', onLeave, hospitalAdmin)).status, 200)
    assert.equal((await add('/appointments', input, reception)).status, 409)
    assert.deepEqual((await (await get(slotPath, reception)).json()).data, [])
  })

  await t.test('Module 05 storage protects allocations and nurse shift windows', async () => {
    const { rows: [ward] } = await pool.query(
      "INSERT INTO wards(name,type) VALUES ('Synthetic ward','general') RETURNING id")
    const { rows: beds } = await pool.query(
      "INSERT INTO beds(ward_id,bed_no) SELECT $1, bed_no FROM unnest(ARRAY['A','B','C']) AS bed_no RETURNING id", [ward.id])
    const { rows: patients } = await pool.query(
      "INSERT INTO patients(full_name) VALUES ('Synthetic ward patient A'),('Synthetic ward patient B'),('Synthetic ward patient C') RETURNING id")
    const insertAdmission = (client, patient, bed) => client.query(
      'INSERT INTO admissions(patient_id,bed_id) VALUES ($1,$2) RETURNING id', [patient.id, bed.id])
    async function compete(operations, constraint) {
      const results = await Promise.allSettled(operations)
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
      const { reason } = results.find(result => result.status === 'rejected')
      assert.equal(reason.constraint, constraint)
      return results.find(result => result.status === 'fulfilled').value.rows[0]
    }
    const current = await compete([
      insertAdmission(pool, patients[0], beds[0]), insertAdmission(pool, patients[0], beds[1]),
    ], 'admissions_active_patient')
    await compete([
      insertAdmission(pool, patients[1], beds[2]), insertAdmission(pool, patients[2], beds[2]),
    ], 'admissions_active_bed')
    await assert.rejects(transaction(pool, async client => {
      await client.query('UPDATE admissions SET discharged_at = now() WHERE id = $1', [current.id])
      await insertAdmission(client, patients[0], beds[2])
    }), { constraint: 'admissions_active_bed' })
    assert.equal((await pool.query('SELECT discharged_at FROM admissions WHERE id = $1', [current.id])).rows[0].discharged_at, null)

    const nurseUser = await fixture('ward-nurse@example.invalid', 'Nurse')
    const { rows: [nurse] } = await pool.query(
      "INSERT INTO nurses(user_id,registration_no,duty_status) VALUES ($1,'SYN-NURSE','off_duty') RETURNING id", [nurseUser])
    const shift = (startsAt, endsAt) => pool.query(
      'INSERT INTO nurse_shifts(nurse_id,ward_id,starts_at,ends_at) VALUES ($1,$2,$3,$4) RETURNING id',
      [nurse.id, ward.id, startsAt, endsAt])
    await compete([
      shift('2099-01-01T08:00:00Z', '2099-01-01T12:00:00Z'),
      shift('2099-01-01T09:00:00Z', '2099-01-01T12:00:00Z'),
    ], 'nurse_shifts_no_overlap')
    await shift('2099-01-01T12:00:00Z', '2099-01-01T16:00:00Z')
    await assert.rejects(shift('2099-01-01T16:00:00Z', '2099-01-01T16:00:00Z'), { code: '23514' })
  })

  await t.test('Module 05 protects ward operations and limits nurse and reception views', async () => {
    const wardWrite = (path, method, body, actor = hospitalAdmin) => write(path, method, body, actor)
    async function resource(response, expected = 201) {
      const result = await response.json()
      assert.equal(response.status, expected, result.error?.code)
      return result.data
    }
    const ward = await resource(await wardWrite('/wards', 'POST', { name: 'Ward API synthetic', type: 'General' }))
    const secondWard = await resource(await wardWrite('/wards', 'POST', { name: 'Other Ward API synthetic', type: 'General' }))
    const wardPath = '/wards/' + ward.id
    const bed = await resource(await wardWrite(wardPath + '/beds', 'POST', { bedNo: '01' }))
    const destination = await resource(await wardWrite('/wards/' + secondWard.id + '/beds', 'POST', { bedNo: '01' }))
    const { rows: [patient] } = await pool.query("INSERT INTO patients(full_name) VALUES ('Synthetic ward API patient') RETURNING id")
    const input = { patientId: patient.id, bedId: bed.id }
    assert.equal((await wardWrite('/admissions', 'POST', input, admin)).status, 403)
    const wardService = createWardNursing({ pool, auth: await createAuth({ pool, settings, identities: { getIdentity } }) })
    const requestId = randomUUID()
    const failure = new Error('Synthetic handoff failed')
    await assert.rejects(transaction(pool, async client => {
      const allocation = await wardService.allocate({ action: 'admit', ...input }, null, {
        identity: { id: operationsId }, authorization: 'Bearer ' + hospitalAdmin.token, requestId,
      }, client)
      const audit = await client.query('SELECT id FROM audit_logs WHERE request_id=$1 AND entity_id=$2',
        [requestId, allocation.id])
      assert.equal(audit.rowCount, 1)
      throw failure
    }), error => error === failure)
    assert.equal((await pool.query('SELECT id FROM admissions WHERE patient_id=$1', [patient.id])).rowCount, 0)
    assert.equal((await pool.query('SELECT id FROM audit_logs WHERE request_id=$1', [requestId])).rowCount, 0)
    const admission = await resource(await wardWrite('/admissions', 'POST', input))
    assert.equal((await wardWrite('/admissions', 'POST', input)).status, 409)
    const transfer = { action: 'transfer', admissionId: admission.id, bedId: destination.id, version: admission.version }
    assert.equal((await wardWrite('/wards/' + secondWard.id + '/actions', 'POST', transfer)).status, 404)
    const moved = await resource(await wardWrite(wardPath + '/actions', 'POST', transfer), 200)
    assert.equal(moved.previousAdmissionId, admission.id)
    const discharge = { action: 'discharge', admissionId: moved.id, version: moved.version }
    assert.equal((await wardWrite('/wards/' + secondWard.id + '/actions', 'POST', discharge)).status, 200)
    assert.equal((await wardWrite('/wards/' + secondWard.id + '/actions', 'POST', discharge)).status, 409)
    const history = await resource(await get(wardPath, hospitalAdmin), 200)
    assert.ok(history.recentAdmissions.find(entry => entry.id === admission.id)?.closedAt)

    const nurseUser = await fixture('module05-roster@example.invalid', 'Nurse')
    const nurseActor = await login('module05-roster@example.invalid')
    const profile = await resource(await wardWrite('/nurses', 'POST', { userId: nurseUser, registrationNo: 'SYN-API', dutyStatus: 'off_duty' }))
    const profilePath = '/nurses/' + profile.id
    assert.equal((await get(wardPath, nurseActor)).status, 404)
    assert.equal((await wardWrite(profilePath, 'PATCH', { dutyStatus: 'on_shift', version: profile.version }, nurseActor)).status, 403)
    const shiftInput = { wardId: ward.id, startsAt: '2099-01-01T08:00:00Z', endsAt: '2099-01-01T12:00:00Z' }
    await resource(await wardWrite(profilePath + '/shifts', 'POST', shiftInput))
    assert.equal((await wardWrite(profilePath + '/shifts', 'POST', shiftInput)).status, 409)
    assert.equal((await resource(await get(profilePath, nurseActor), 200)).shifts.length, 1)
    const assignedWard = await resource(await get(wardPath, nurseActor), 200)
    assert.equal(assignedWard.recentAdmissions, undefined)
    assert.equal(assignedWard.bedList[0].admissionId, undefined)
    assert.equal((await get('/wards/' + secondWard.id, nurseActor)).status, 404)

    await fixture('module05-reception@example.invalid', 'Receptionist')
    const receptionActor = await login('module05-reception@example.invalid')
    const availability = await resource(await get(wardPath, receptionActor), 200)
    assert.equal(availability.bedList[0].available, true)
    assert.equal(availability.bedList[0].patientId, undefined)
    assert.equal(availability.recentAdmissions, undefined)
    assert.equal((await wardWrite('/admissions', 'POST', input, receptionActor)).status, 403)
    assert.equal((await get('/nurses', receptionActor)).status, 403)
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE entity_id=$1 AND action='admissions.transfer.close'", [admission.id])).rows[0].count, 1)
  })

  const deactivate = id => '/users/' + id + '/actions'
  const change = { action: 'deactivate', version: 1, reason: 'access_suspended' }
  const changes = await Promise.all([
    write(deactivate(adminId), 'POST', change, admin),
    write(deactivate(secondId), 'POST', change, second),
  ])
  assert.deepEqual(changes.map(response => response.status).sort(), [200, 409])
  assert.equal((await pool.query('SELECT count(*)::int AS total FROM users WHERE active AND id=ANY($1::uuid[])', [[adminId, secondId]])).rows[0].total, 1)
  for (let attempt = 0; attempt < 11; attempt++) {
    const rejected = await call('/auth/login', { method: 'POST', body: { email: 'unknown@example.invalid', password } })
    assert.equal(rejected.status, attempt === 10 ? 429 : 401)
  }
  assert.ok((await pool.query("SELECT 1 FROM audit_logs WHERE reason='REFRESH_REUSE' AND outcome='denied'")).rowCount)

  await t.test('Module 06 scopes theatre reservations and keeps emergency intake minimal', async () => {
    const getData = async (response, expected) => {
      const body = await response.json()
      assert.equal(response.status, expected, JSON.stringify(body.error))
      return body.data
    }
    const id = async (sql, values) => (await pool.query(sql, values)).rows[0].id
    const clinician = await fixture('theatre-lead@example.invalid', 'Doctor')
    const backup = await fixture('theatre-backup@example.invalid', 'Doctor')
    const theatreNurse = await fixture('theatre-nurse@example.invalid', 'Nurse')
    await fixture('urgent-intake@example.invalid', 'Receptionist')
    const operations = (await login('operations@example.invalid')).token
    const lead = (await login('theatre-lead@example.invalid')).token
    const unrelated = (await login('theatre-backup@example.invalid')).token
    const receptionist = (await login('urgent-intake@example.invalid')).token
    const assignedNurse = (await login('theatre-nurse@example.invalid')).token
    const patientId = await id("INSERT INTO patients(full_name) VALUES ('Synthetic theatre patient') RETURNING id")
    const doctorId = await id("INSERT INTO doctors(user_id,registration_no,specialty) VALUES ($1,'MOD06-1','Surgery') RETURNING id", [clinician])
    const secondDoctor = await id("INSERT INTO doctors(user_id,registration_no,specialty) VALUES ($1,'MOD06-2','Surgery') RETURNING id", [backup])
    const theatreId = await id("INSERT INTO theatres(name) VALUES ('Synthetic theatre A') RETURNING id")
    const alternateTheatre = await id("INSERT INTO theatres(name) VALUES ('Synthetic theatre B') RETURNING id")
    assert.equal((await getData(await call('/theatres', { token: operations }), 200)).length, 2)
    assert.deepEqual(await getData(await call('/theatres', { token: unrelated }), 200), [])
    await id("INSERT INTO nurses(user_id,registration_no,duty_status) VALUES ($1,'MOD06-N','off_duty') RETURNING id", [theatreNurse])
    const window = { startsAt: new Date(Date.now() + 86400000).toISOString(), endsAt: new Date(Date.now() + 90000000).toISOString() }
    const body = { patientId, doctorId, theatreId, procedureName: 'Synthetic procedure', ...window }
    const post = (path, payload, token = operations) => call(path, { method: 'POST', body: payload, token })

    const competing = await Promise.all([post('/surgeries', body), post('/surgeries', body)])
    assert.deepEqual(competing.map(response => response.status).sort(), [201, 409])
    const surgery = await getData(competing.find(response => response.status === 201), 201)
    const surgeryPath = '/surgeries/' + surgery.id
    assert.equal((await post('/surgeries', { ...body, theatreId: alternateTheatre })).status, 409)
    assert.equal((await call(surgeryPath, { token: unrelated })).status, 404)
    const emptyList = await call('/surgeries', { token: unrelated })
    assert.equal(emptyList.status, 200)
    assert.equal((await emptyList.json()).meta.total, 0)
    assert.equal((await post(surgeryPath + '/staff', { userId: adminId })).status, 409)
    const assignment = await getData(await post(surgeryPath + '/staff', { userId: theatreNurse }), 201)
    assert.equal((await call(surgeryPath, { token: assignedNurse })).status, 200)
    const otherSurgery = await getData(await post('/surgeries', { ...body, doctorId: secondDoctor, theatreId: alternateTheatre }), 201)
    assert.equal((await post('/surgeries/' + otherSurgery.id + '/staff', { userId: theatreNurse })).status, 409)
    assert.equal((await post(surgeryPath + '/actions', { action: 'confirm', version: assignment.version })).status, 403)
    assert.equal((await post(surgeryPath + '/actions', { action: 'confirm', version: surgery.version }, lead)).status, 409)
    assert.equal((await post(surgeryPath + '/actions', { action: 'complete', version: assignment.version }, lead)).status, 409)
    const confirmed = await getData(await post(surgeryPath + '/actions', { action: 'confirm', version: assignment.version }, lead), 200)
    assert.equal(confirmed.status, 'confirmed')
    assert.equal((await post(surgeryPath + '/actions', { action: 'cancel', version: confirmed.version })).status, 422)
    const cancelled = await getData(await post(surgeryPath + '/actions',
      { action: 'cancel', version: confirmed.version, reason: 'Synthetic schedule change' }), 200)
    assert.equal(cancelled.status, 'cancelled')
    const otherAction = '/surgeries/' + otherSurgery.id + '/actions'
    let current = otherSurgery
    for (const [action, status] of [['confirm', 'confirmed'], ['start', 'in_progress'], ['complete', 'completed']]) {
      current = await getData(await post(otherAction, { action, version: current.version }, unrelated), 200)
      assert.equal(current.status, status)
    }

    assert.equal((await post('/emergency-cases', { patientId: null }, receptionist)).status, 422)
    assert.equal((await post('/emergency-cases', { patientId, acuity: 'urgent' }, receptionist)).status, 422)
    const emergency = await getData(await post('/emergency-cases', { patientId }, receptionist), 201)
    const emergencyPath = '/emergency-cases/' + emergency.id
    const adminView = await getData(await call(emergencyPath, { token: operations }), 200)
    assert.deepEqual(Object.keys(adminView).sort(), ['arrivalAt', 'id', 'status', 'version'])
    const intakeList = await call('/emergency-cases?status=registered', { token: receptionist })
    assert.equal(intakeList.status, 200)
    assert.deepEqual((await intakeList.json()).meta.summary, { total: 1, active: 1, resolved: 0 })
    assert.equal((await call(emergencyPath, { token: unrelated })).status, 404)
    assert.equal((await post(emergencyPath + '/actions',
      { action: 'close', version: emergency.version, reason: 'Synthetic closure' }, receptionist)).status, 403)
    const traces = await pool.query('SELECT action FROM audit_logs WHERE entity_id=$1 ORDER BY action', [emergency.id])
    assert.ok(traces.rows.some(row => row.action === 'emergency-cases.create'))

    const provisional = await getData(await post('/emergency-cases', {}, receptionist), 201)
    assert.match(provisional.temporaryIdentifier, /^TMP-[A-F0-9]{32}$/)
    const identity = await pool.query('SELECT provisional,user_id FROM patients WHERE id=$1', [provisional.patientId])
    assert.deepEqual(identity.rows, [{ provisional: true, user_id: null }])
    const flow = '/emergency-cases/' + provisional.id
    const action = (input, token) => post(flow + '/actions', input, token)
    let tracked = await getData(await action({ action: 'set_doctor', doctorId, version: provisional.version }), 200)
    const nurseResult = await pool.query('SELECT id FROM nurses WHERE user_id=$1', [theatreNurse])
    const nurseId = nurseResult.rows[0].id
    assert.equal((await call(flow, { token: assignedNurse })).status, 404)
    tracked = await getData(await action({ action: 'add_nurse', nurseId, version: tracked.version }), 200)
    assert.equal((await call(flow, { token: assignedNurse })).status, 200)
    assert.equal((await action({ action: 'triage', acuity: 0, version: tracked.version }, lead)).status, 422)
    assert.equal((await action({ action: 'triage', acuity: 2, notes: 'Synthetic\u0000note',
      version: tracked.version }, lead)).status, 422)
    assert.equal((await action({ action: 'triage', acuity: 2, version: tracked.version }, unrelated)).status, 404)
    tracked = await getData(await action({ action: 'triage', acuity: 2, notes: 'Synthetic case note', version: tracked.version }, lead), 200)
    assert.equal(tracked.status, 'triaged')
    assert.equal(tracked.notes, 'Synthetic case note')
    const nursingView = await getData(await call(flow, { token: assignedNurse }), 200)
    assert.equal(nursingView.acuity, 2)
    assert.equal(nursingView.notes, undefined)
    assert.equal((await getData(await call(flow, { token: operations }), 200)).acuity, undefined)
    tracked = await getData(await call(flow, { method: 'PATCH', token: lead, body: { version: tracked.version, acuity: 3 } }), 200)
    assert.equal(tracked.acuity, 3)
    tracked = await getData(await action({ action: 'remove_nurse', nurseId, version: tracked.version }), 200)
    assert.equal((await call(flow, { token: assignedNurse })).status, 404)
    const nurseHistory = await pool.query(
      'SELECT removed_at IS NOT NULL AS removed FROM emergency_case_nurses WHERE case_id=$1 AND nurse_id=$2',
      [provisional.id, nurseId])
    assert.deepEqual(nurseHistory.rows, [{ removed: true }])
    const wardId = await id("INSERT INTO wards(name,type) VALUES ('Synthetic emergency ward','General') RETURNING id")
    const bedId = await id("INSERT INTO beds(ward_id,bed_no) VALUES ($1,'ED-1') RETURNING id", [wardId])
    const occupiedBed = await id("INSERT INTO beds(ward_id,bed_no) VALUES ($1,'ED-2') RETURNING id", [wardId])
    await id('INSERT INTO admissions(patient_id,bed_id) VALUES ($1,$2) RETURNING id', [patientId, occupiedBed])
    assert.equal((await action({ action: 'transfer', bedId, version: tracked.version })).status, 409)
    tracked = await getData(await action({ action: 'request_admission', reason: 'Synthetic disposition', version: tracked.version }, lead), 200)
    assert.equal(tracked.status, 'admission_requested')
    assert.equal((await action({ action: 'transfer', bedId, version: tracked.version }, lead)).status, 403)
    assert.equal((await action({ action: 'transfer', bedId: occupiedBed, version: tracked.version })).status, 409)
    const afterConflict = await getData(await call(flow, { token: operations }), 200)
    assert.equal(afterConflict.version, tracked.version)
    assert.equal(afterConflict.status, 'admission_requested')
    assert.equal((await pool.query('SELECT id FROM admissions WHERE patient_id=$1', [provisional.patientId])).rowCount, 0)
    const moved = await getData(await action({ action: 'transfer', bedId, version: tracked.version }), 200)
    assert.equal(moved.status, 'transferred')
    const allocation = await pool.query('SELECT patient_id,bed_id FROM admissions WHERE id=$1', [moved.admissionId])
    assert.deepEqual(allocation.rows, [{ patient_id: provisional.patientId, bed_id: bedId }])
    const assigned = await getData(await post(emergencyPath + '/actions',
      { action: 'set_doctor', doctorId, version: emergency.version }), 200)
    const triaged = await getData(await post(emergencyPath + '/actions',
      { action: 'triage', acuity: 5, version: assigned.version }, lead), 200)
    const closed = await getData(await post(emergencyPath + '/actions',
      { action: 'close', reason: 'Synthetic closure', version: triaged.version }, lead), 200)
    assert.equal(closed.status, 'closed')
  })
})
