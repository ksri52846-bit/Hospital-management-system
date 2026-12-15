import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:https'
import bcrypt from 'bcrypt'
import { localhostTls } from '../../localhost-tls.mjs'
import { createApp } from '../src/app.js'
import { createPool } from '../src/config/database.js'
import { insertUser, changeRoles } from '../src/modules/users/repository.js'

const owner = process.env.TEST_REPORT_OWNER_URL
const reader = process.env.TEST_REPORT_DATABASE_URL
test('Module 08 HTTPS reporting and scoped CSV against isolated PostgreSQL', { skip: !owner, timeout: 60000 }, async t => {
  const db = new URL(owner)
  assert.match(db.pathname, /^\/careplus_test_[a-z0-9]+$/)
  assert.equal(db.hostname, '127.0.0.1')
  const source = new URL(reader)
  assert.equal(source.host, db.host)
  assert.equal(source.pathname, db.pathname)
  assert.notEqual(source.username, db.username)
  assert.notEqual(db.pathname, process.env.TEST_DATABASE_URL && new URL(process.env.TEST_DATABASE_URL).pathname)
  const pool = createPool(owner)
  const reportPool = createPool(reader)
  t.after(() => Promise.all([pool.end(), reportPool.end()]))
  const rows = async (sql, args) => (await pool.query(sql, args)).rows
  assert.equal((await rows('SELECT count(*) FROM users'))[0].count, '0')
  await assert.rejects(reportPool.query('SELECT id FROM patients LIMIT 0'), { code: '42501' })
  assert.equal((await reportPool.query("SELECT has_table_privilege('payments','UPDATE') AS allowed")).rows[0].allowed, false)

  const settings = { JWT_SECRET: randomUUID() + randomUUID(), JWT_ISSUER: 'reports-test', JWT_AUDIENCE: 'web',
    ACCESS_TOKEN_SECONDS: 180, SESSION_SECONDS: 300, BCRYPT_COST: 10, PASSWORD_MIN_LENGTH: 12,
    CORS_ORIGIN: 'https://localhost:5173' }
  const server = createServer(localhostTls({}, process.cwd()), await createApp({ pool, reportPool, settings }))
    .listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const url = 'https://127.0.0.1:' + server.address().port + '/api/v1'
  const password = randomUUID()
  const hash = await bcrypt.hash(password, 10)
  const roles = await rows('SELECT id,name FROM roles')
  async function account(role) {
    const email = randomUUID() + '@example.invalid'
    const { id } = await insertUser(pool, email, hash, true)
    await changeRoles(pool, id, [roles.find(row => row.name === role).id])
    const login = await fetch(url + '/auth/login', { method: 'POST', headers: {
      Origin: settings.CORS_ORIGIN, 'Content-Type': 'application/json', 'X-CarePlus-Request': '1',
    }, body: JSON.stringify({ email, password }) })
    assert.equal(login.status, 200)
    return { id, token: (await login.json()).data.accessToken }
  }
  const admin = await account('Hospital Administrator')
  const limited = await account('Super Admin')
  const doctor = await account('Doctor')
  const other = await account('Doctor')
  const cashier = await account('Billing Staff')
  const second = await account('Billing Staff')
  const patient = await account('Patient')
  const range = 'from=2024-02-29&to=2024-03-01'
  const get = (actor, route, query = range) => fetch(url + '/reports/' + route + '?' + query,
    { headers: actor ? { Authorization: 'Bearer ' + actor.token } : {} })
  async function data(actor, route = 'summary', query) {
    const response = await get(actor, route, query)
    assert.equal(response.status, 200)
    return (await response.json()).data
  }
  assert.equal((await get(null, 'summary')).status, 401)
  assert.deepEqual((await data(admin)).totals, { patients: 0, appointments: 0, revenue: '0.00' })
  const [person] = await rows(`INSERT INTO patients(full_name,created_at) VALUES
    ('Private Example','2024-02-28 18:30Z'), ('Outside','2024-02-28 18:29:59Z'),
    ('After','2024-03-01 18:30Z') RETURNING id`)
  for (const [actor, specialty] of [[doctor, '=1+1'], [other, 'Example']]) {
    const [profile] = await rows('INSERT INTO doctors(user_id,registration_no,specialty) VALUES($1,$2,$3) RETURNING id',
      [actor.id, randomUUID(), specialty])
    const [slot] = await rows(`INSERT INTO doctor_slots(doctor_id,starts_at,ends_at)
      VALUES ($1,'2024-02-29 18:30Z','2024-02-29 19:00Z') RETURNING id`, [profile.id])
    await rows(`INSERT INTO appointments(patient_id,slot_id,status) VALUES ($1,$2,'cancelled'),($1,$2,'booked')`, [person.id, slot.id])
  }
  const [bill] = await rows("INSERT INTO bills(patient_id,status,issued_at) VALUES ($1,'paid','2024-02-28 18:30Z') RETURNING id", [person.id])
  await rows("INSERT INTO bill_items(bill_id,description,quantity,unit_price) VALUES ($1,'A',1,0.10),($1,'B',1,0.20)", [bill.id])
  await rows(`INSERT INTO payments(bill_id,actor_id,amount,method,idempotency_key,created_at) VALUES
    ($1,$2,0.10,'cash',$4,'2024-02-28 18:30Z'), ($1,$3,0.20,'demo',$5,'2024-03-01 18:29:59Z')`,
  [bill.id, cashier.id, second.id, randomUUID(), randomUUID()])
  const summary = await data(admin)
  assert.deepEqual(summary.totals, { patients: 1, appointments: 2, revenue: '0.30' })
  assert.equal(summary.departments.length, 2)
  assert.deepEqual((await data(doctor)).totals, { appointments: 1 })
  assert.deepEqual((await data(cashier)).totals, { revenue: '0.10' })
  assert.deepEqual((await data(limited)).totals, { patients: 1, appointments: 2 })
  for (const group of ['daily', 'monthly', 'weekly']) {
    const result = await data(admin, 'trends', range + '&groupBy=' + group)
    assert.deepEqual(result.totals, summary.totals)
    assert.equal(result.series.length, group === 'weekly' ? 1 : 2)
    if (group !== 'weekly') {
      assert.equal(result.series[0].revenue, '0.10')
      assert.equal(result.series[1].appointments, 2)
    }
    assert.ok(!JSON.stringify(result).includes(person.id))
  }
  for (const actor of [limited, doctor, cashier, patient]) {
    assert.equal((await get(actor, 'export', range + '&type=csv')).status, 403)
    if (actor === patient) assert.equal((await get(actor, 'summary')).status, 403)
    else {
      const trends = await data(actor, 'trends', range + '&groupBy=daily')
      assert.ok(!('departments' in trends))
      assert.deepEqual(Object.keys(trends.series[0]).sort(), ['from', 'to', ...Object.keys(trends.totals)].sort())
    }
  }
  assert.equal((await get(admin, 'trends', range + '&groupBy=day%27%3B--')).status, 422)
  assert.equal((await get(admin, 'summary', range + '&from=2024-02-29')).status, 422)
  const file = await get(admin, 'export', range + '&type=csv')
  assert.equal(file.status, 200)
  assert.match(file.headers.get('content-type'), /^text\/csv/)
  const text = await file.text()
  assert.match(text, /"'=1\+1"/)
  assert.match(text, /"0.20"/)
  assert.ok(!text.includes(person.id) && !text.includes('Private Example'))
  const events = await rows("SELECT outcome FROM audit_logs WHERE action='reports.export'")
  assert.equal(events.filter(row => row.outcome === 'allowed').length, 1)
  assert.equal(events.filter(row => row.outcome === 'denied').length, 4)
  await rows('UPDATE sessions SET revoked_at=now() WHERE user_id=$1', [admin.id])
  assert.equal((await get(admin, 'export', range + '&type=csv')).status, 401)
})
