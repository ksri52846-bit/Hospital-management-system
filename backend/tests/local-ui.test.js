import { adminEmail } from '../src/modules/authentication/admin.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, request } from 'node:https'
import { duplexPair } from 'node:stream'
import { connect } from 'node:tls'
import test from 'node:test'
import bcrypt from 'bcrypt'
import pg from 'pg'
import { localhostTls } from '../../localhost-tls.mjs'
import { createApp } from '../src/app.js'

test('single-origin HTTPS UI and session lifecycle', { skip: process.env.TEST_LOCAL_UI !== '1', timeout: 30000 }, async t => {
  const url = new URL(process.env.DATABASE_URL)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.pathname, '/careplus_dev')
  const client = new pg.Client({ connectionString: url.href })
  await client.connect()
  t.after(() => client.end())
  // Restrict every application query to empty, connection-private tables.
  await client.query(`
    SET search_path TO pg_temp;
    CREATE TEMP TABLE users (LIKE public.users INCLUDING ALL);
    CREATE TEMP TABLE reset_tokens (LIKE public.reset_tokens INCLUDING ALL);
    CREATE TEMP TABLE sessions (LIKE public.sessions INCLUDING ALL);
    CREATE TEMP TABLE roles (LIKE public.roles INCLUDING ALL);
    CREATE TEMP TABLE user_roles (LIKE public.user_roles INCLUDING ALL);
    CREATE TEMP TABLE patients (LIKE public.patients INCLUDING ALL);
    CREATE TEMP TABLE doctors (LIKE public.doctors INCLUDING ALL);
    CREATE TEMP TABLE doctor_slots (LIKE public.doctor_slots INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
    CREATE TEMP TABLE appointments (LIKE public.appointments INCLUDING ALL);
    CREATE TEMP TABLE wards (LIKE public.wards INCLUDING ALL);
    CREATE TEMP TABLE nurses (LIKE public.nurses INCLUDING ALL);
    CREATE TEMP TABLE beds (LIKE public.beds INCLUDING ALL);
    CREATE TEMP TABLE admissions (LIKE public.admissions INCLUDING ALL);
    CREATE TEMP TABLE nurse_shifts (LIKE public.nurse_shifts INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
    CREATE TEMP TABLE medicines (LIKE public.medicines INCLUDING ALL);
    CREATE TEMP TABLE medicine_batches (LIKE public.medicine_batches INCLUDING ALL);
    CREATE TEMP TABLE bills (LIKE public.bills INCLUDING ALL);
    CREATE TEMP TABLE bill_items (LIKE public.bill_items INCLUDING ALL);
    CREATE TEMP TABLE payments (LIKE public.payments INCLUDING ALL);
    CREATE TEMP TABLE theatres (LIKE public.theatres INCLUDING ALL);
    CREATE TEMP TABLE surgeries (LIKE public.surgeries INCLUDING ALL);
    CREATE TEMP TABLE surgery_staff (LIKE public.surgery_staff INCLUDING ALL);
    CREATE TEMP TABLE emergency_cases (LIKE public.emergency_cases INCLUDING ALL);
    CREATE TEMP TABLE emergency_case_nurses (LIKE public.emergency_case_nurses INCLUDING ALL);
    CREATE TEMP TABLE audit_logs (action text, actor_id uuid, entity_type text,
      entity_id uuid, request_id text, outcome text, reason text);
  `)
  const email = adminEmail
  const password = randomUUID()
  await client.query('INSERT INTO users(email,password_hash) VALUES ($1,$2)', [email, await bcrypt.hash(password, 4)])
  await client.query("INSERT INTO roles SELECT * FROM public.roles WHERE name IN ('Super Admin', 'Doctor', 'Patient', 'Nurse', 'Hospital Administrator', 'Receptionist')")
  await client.query("INSERT INTO user_roles(user_id,role_id) SELECT users.id, roles.id FROM users CROSS JOIN roles WHERE roles.name='Super Admin'")
  await client.query("INSERT INTO users(email,password_hash) SELECT 'other@example.invalid', password_hash FROM users")
  await client.query("INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u CROSS JOIN roles r WHERE u.email='other@example.invalid' AND r.name='Super Admin'")
  const migration = readFileSync(new URL('../src/db/migrations/015_admin_creation.sql', import.meta.url), 'utf8')
  await client.query(migration)
  const query = client.query.bind(client)
  const pool = { query, connect: async () => ({ query, release() {} }) }
  const origin = 'https://127.0.0.1:3001'
  const settings = {
    NODE_ENV: 'development', CORS_ORIGIN: origin, JWT_SECRET: randomUUID() + randomUUID(),
    JWT_ISSUER: 'test', JWT_AUDIENCE: 'test', ACCESS_TOKEN_SECONDS: 60, SESSION_SECONDS: 120, BCRYPT_COST: 4,
  }
  const tls = localhostTls(process.env, process.cwd())
  const ca = readFileSync(new URL('../../frontend/.tls/careplus-local-ca.pem', import.meta.url))
  const messages = new Map()
  const deliver = async ({ email, link }) => { messages.set(email, link) }
  const server = createServer(tls, await createApp({ pool, settings, localUi: true, deliver }))
  // Exercise the real TLS handshake and Express stack over paired test streams.
  function call(path, headers = {}, body, method = body ? 'POST' : 'GET') {
    return new Promise((resolve, reject) => {
      const req = request(new URL(path, origin), {
        method,
        headers: { Origin: origin, 'X-CarePlus-Request': '1', 'Content-Type': 'application/json', ...headers },
        createConnection() {
          const [browser, api] = duplexPair()
          server.prependOnceListener('secureConnection', socket => Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' }))
          server.emit('connection', api)
          return connect({ socket: browser, host: '127.0.0.1', ca })
        },
      }, res => {
        if (!res.socket.authorized) return reject(new Error('Untrusted certificate'))
        let text = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
      })
      req.on('error', reject)
      req.end(body && JSON.stringify(body))
    })
  }
  const page = await call('/login')
  assert.equal(page.status, 200)
  const assets = [...page.text.matchAll(/"(\/assets\/[^"]+)"/g)]
  assert.ok(assets.length >= 2)
  for (const [, path] of assets) {
    const asset = await call(path)
    assert.equal(asset.status, 200)
    assert.doesNotMatch(asset.text, /https?:\/\/(localhost|127\.0\.0\.1):\d+/)
  }
  for (const path of ['/api/v1/unknown', '/.env', '/assets/private.pem']) {
    assert.equal((await call(path)).status, 404)
  }
  assert.equal((await call('/api/v1/roles')).status, 401)
  const login = '/api/v1/auth/login'
  assert.equal((await call(login, { Origin: 'https://localhost:5173' }, { email, password })).status, 403)
  assert.equal((await call(login, {}, { email: 'other@example.invalid', password })).status, 401)
  const sessions = new Map()
  for (const [index, name] of ['Doctor', 'Patient', 'Nurse', 'Hospital Administrator', 'Receptionist'].entries()) {
    const address = 'portal' + index + '@example.invalid'
    await query('INSERT INTO users(email,password_hash) SELECT $1, password_hash FROM users WHERE email=$2', [address, email])
    await query('INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u CROSS JOIN roles r WHERE u.email=$1 AND r.name=$2', [address, name])
    const response = await call(login, {}, { email: address, password })
    assert.equal(response.status, 200)
    assert.deepEqual(JSON.parse(response.text).data.user.roles, [name])
    const refreshed = await call('/api/v1/auth/refresh', { Cookie: response.headers['set-cookie'][0].split(';')[0] }, {})
    assert.equal(refreshed.status, 200)
    const session = JSON.parse(refreshed.text).data
    sessions.set(name, session)
    assert.deepEqual(session.user.roles, [name])
    assert.equal((await call('/api/v1/roles', { Authorization: 'Bearer ' + session.accessToken })).status, 403)
    if (name === 'Nurse' || name === 'Patient') {
      assert.equal((await call('/api/v1/auth/forgot-password', {}, { email: address })).status, 202)
      const token = new URLSearchParams(new URL(messages.get(address)).hash.slice(1)).get('token')
      const newPassword = randomUUID()
      const reset = () => call('/api/v1/auth/reset-password', {}, { token, newPassword })
      assert.equal((await reset()).status, 204)
      assert.equal((await reset()).status, 422)
      assert.equal((await call('/api/v1/roles', { Authorization: 'Bearer ' + session.accessToken })).status, 401)
      assert.equal((await call(login, {}, { email: address, password })).status, 401)
      const result = await call(login, {}, { email: address, password: newPassword })
      assert.equal(result.status, 200)
      assert.deepEqual(JSON.parse(result.text).data.user.roles, [name])
    }
  }
  await t.test('create and list scheduling records with separate staff roles', async () => {
    const reception = { Authorization: 'Bearer ' + sessions.get('Receptionist').accessToken }
    const operations = { Authorization: 'Bearer ' + sessions.get('Hospital Administrator').accessToken }
    async function create(path, headers, body) {
      const response = await call('/api/v1/' + path, headers, body)
      assert.equal(response.status, 201)
      return JSON.parse(response.text).data
    }
    const profile = { userId: sessions.get('Doctor').user.id, registrationNo: 'DEMO-10', specialty: 'General' }
    assert.equal((await call('/api/v1/doctors', reception, profile)).status, 403)
    const doctor = await create('doctors', operations, profile)
    const patient = await create('patients', reception, { fullName: 'Example Patient' })
    const slot = await create('doctors/' + doctor.id + '/slots', operations, {
      startsAt: new Date(Date.now() + 3600000).toISOString(), endsAt: new Date(Date.now() + 5400000).toISOString(),
    })
    const booking = { patientId: patient.id, slotId: slot.id }
    const appointment = await create('appointments', reception, booking)
    assert.equal((await call('/api/v1/appointments', reception, booking)).status, 409)
    for (const [path, record] of [['doctors', doctor], ['patients', patient], ['appointments', appointment]]) {
      const response = await call('/api/v1/' + path + '?page=1&status=all&search=', reception)
      assert.equal(response.status, 200)
      const { data, meta } = JSON.parse(response.text)
      assert.equal(meta.total, 1)
      assert.equal(data[0].id, record.id)
    }
  })
  const signed = await call(login, {}, { email, password })
  assert.equal(signed.status, 200)
  assert.equal(signed.headers['access-control-allow-origin'], origin)
  const cookie = signed.headers['set-cookie'][0]
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/)
  const rotated = await call('/api/v1/auth/refresh', { Cookie: cookie.split(';')[0] }, {})
  assert.equal(rotated.status, 200)
  const next = rotated.headers['set-cookie'][0].split(';')[0]
  assert.ok(next !== cookie.split(';')[0])
  const auth = { Authorization: 'Bearer ' + JSON.parse(rotated.text).data.accessToken }
  assert.equal((await call('/api/v1/medical-records', auth)).status, 403)
  await t.test('Main Admin creates and lists operational records with limited fields', async () => {
    async function add(path, body) {
      const response = await call('/api/v1/' + path, auth, body)
      assert.equal(response.status, 201, path + ' create returned ' + response.status)
      const record = JSON.parse(response.text).data
      const list = await call('/api/v1/' + path, auth)
      assert.equal(list.status, 200, path + ' list')
      assert.ok(JSON.parse(list.text).data.some(row => row.id === record.id), path)
      return record
    }
    const patient = await add('patients', { fullName: 'Example Admin Patient', phone: '12345678' })
    assert.equal(patient.phone, undefined)
    const doctorUser = await query("INSERT INTO users(email,active) VALUES ('second-doctor@example.invalid', true) RETURNING id")
    const userId = doctorUser.rows[0].id
    await query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE name='Doctor'", [userId])
    const doctor = await add('doctors', { userId, registrationNo: 'DEMO-22', specialty: 'General' })
    const future = hours => new Date(Date.now() + 3600000 * hours).toISOString()
    const slot = await add('doctors/' + doctor.id + '/slots', { startsAt: future(2), endsAt: future(3) })
    const appointment = await add('appointments', { patientId: patient.id, slotId: slot.id })
    assert.equal(appointment.patientName, patient.fullName)
    const ward = await add('wards', { name: 'West', type: 'General' })
    assert.equal((await call('/api/v1/wards/' + ward.id + '/beds', auth, { bedNo: 'W1' })).status, 201)
    const nurse = await add('nurses', { userId: sessions.get('Nurse').user.id, registrationNo: 'N-21', dutyStatus: 'off_duty' })
    assert.equal((await call('/api/v1/nurses/' + nurse.id + '/shifts', auth, {
      wardId: ward.id, startsAt: future(4), endsAt: future(6),
    })).status, 201)
    const medicine = await add('medicines', { sku: 'SAMPLE', name: 'Sample', category: 'Example', unitPrice: '1.00', reorderLevel: 3 })
    assert.equal(medicine.batches, undefined)
    const bill = await add('bills', { patientId: patient.id })
    assert.equal(bill.status, 'draft')
    const emergency = await add('emergency-cases', { patientId: patient.id })
    assert.equal(emergency.acuity, undefined)
    assert.equal(emergency.notes, undefined)
    const theatre = await query("INSERT INTO theatres(name) VALUES ('Example theatre') RETURNING id")
    await add('surgeries', { patientId: patient.id, doctorId: doctor.id, theatreId: theatre.rows[0].id,
      procedureName: 'Example', startsAt: future(5), endsAt: future(6) })
    assert.equal((await call('/api/v1/bills/' + bill.id + '/payments', auth, {
      amount: '1.00', method: 'demo', idempotencyKey: randomUUID(),
    })).status, 403)
    for (const path of ['medical-records', 'prescriptions', 'lab-orders', 'admissions']) {
      assert.equal((await call('/api/v1/' + path, auth, {})).status, 403, path)
    }
  })
  const roles = await call('/api/v1/roles', auth)
  assert.equal(roles.status, 200)
  const doctor = JSON.parse(roles.text).data.find(role => role.name === 'Doctor')
  const users = '/api/v1/users'
  const self = users + '/' + JSON.parse(rotated.text).data.user.id
  const deactivate = { action: 'deactivate', version: 1, reason: 'employment_ended' }
  assert.equal((await call(self + '/actions', auth, deactivate)).status, 403)
  assert.equal((await call(self, auth, { version: 1, email: 'change@example.invalid' }, 'PATCH')).status, 403)
  const created = await call(users, auth, { email: 'test@example.invalid' })
  assert.equal(created.status, 201)
  const path = users + '/' + JSON.parse(created.text).data.id
  assert.equal((await call(path, auth)).status, 200)
  const update = { email: 'edit@example.invalid', version: 1 }
  assert.equal((await call(path, auth, update, 'PATCH')).status, 200)
  assert.equal((await call(path, auth, update, 'PATCH')).status, 409)
  assert.equal((await call(path + '/roles', auth, { version: 2, roleIds: [doctor.id] }, 'PUT')).status, 200)
  assert.equal((await call(path + '/actions', auth, { version: 3, action: 'activate' })).status, 200)
  assert.equal((await call(path + '/actions', auth, { ...deactivate, version: 4 })).status, 200)
  await query("UPDATE roles SET name='Former Admin' WHERE name='Super Admin'")
  assert.equal((await call('/api/v1/roles', auth)).status, 401)
  assert.equal((await call('/api/v1/auth/refresh', { Cookie: next }, {})).status, 401)
  await query("UPDATE roles SET name='Super Admin' WHERE name='Former Admin'")
  assert.equal((await call('/api/v1/auth/logout', { Cookie: next }, {})).status, 204)
  assert.equal((await call('/api/v1/roles', auth)).status, 401)
  assert.equal((await call('/api/v1/auth/refresh', { Cookie: next }, {})).status, 401)
})
