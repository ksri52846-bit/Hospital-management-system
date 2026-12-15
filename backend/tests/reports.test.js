import test from 'node:test'
import assert from 'node:assert/strict'
import { csv, maxRows, maxBytes } from '../src/modules/reports/export.js'
import { queries } from '../src/modules/reports/validation.js'
import { reportScope } from '../src/modules/reports/service.js'
import { createReader } from '../src/modules/reports/repository.js'
import { readEnvironment } from '../src/config/environment.js'
import { randomUUID } from 'node:crypto'

test('report connections require a separate account and the same database', () => {
  const settings = { DATABASE_URL: 'postgres://app@localhost/synthetic', JWT_SECRET: randomUUID() + randomUUID(),
    CORS_ORIGIN: 'https://localhost:5173', BCRYPT_COST: '10', PASSWORD_MIN_LENGTH: '12',
    JWT_ISSUER: 'test', JWT_AUDIENCE: 'web', ACCESS_TOKEN_SECONDS: '60', SESSION_SECONDS: '120' }
  const read = value => readEnvironment({ ...settings, REPORT_DATABASE_URL: 'postgres://' + value })
  assert.doesNotThrow(() => read('reader@localhost/synthetic'))
  for (const url of ['app@localhost/synthetic', 'reader@localhost/other', 'reader@localhost/synthetic?user=app']) {
    assert.throws(() => read(url), /REPORT_DATABASE_URL/)
  }
})

test('only identical in-flight reads share work, including staff assignment keys', async () => {
  let count = 0
  const read = createReader({ connect: async () => ({
    release() {}, async query(sql, values) {
      if (!values) return
      count++
      return { rows: [{ id: values[6] }] }
    },
  }) })
  const run = (id, groupBy = 'daily') => read({ doctor: id }, { from: '2024-01-01', to: '2024-01-02', groupBy }, 'Asia/Kolkata')
  const result = await Promise.all([run('first'), run('first'), run('other'), run('first', 'weekly')])
  assert.deepEqual(result.map(row => row.id), ['first', 'first', 'other', 'first'])
  assert.equal(count, 3)
  await run('first')
  assert.equal(count, 4)
})

test('report queries enforce calendar validity, 365 inclusive days and fixed parameter sets', () => {
  const dates = { from: '2024-01-01', to: '2024-12-30' }
  assert.ok(queries.summary.safeParse(dates).success)
  for (const changes of [{ to: '2024-12-31' }, { from: '2024-02-30' }, { to: '2023-12-31' },
    { from: ['2024-01-01'] }, { scope: 'all' }, { from: "2024-01-01' OR TRUE" }]) {
    assert.equal(queries.summary.safeParse({ ...dates, ...changes }).success, false)
  }
  assert.equal(queries.trends.safeParse({ ...dates, groupBy: "day');--" }).success, false)
  assert.equal(queries.export.safeParse({ ...dates, type: 'xlsx' }).success, false)
})

test('roles and permissions must agree for scope and export', () => {
  for (const roles of [['Patient'], ['Nurse'], ['Doctor'], ['Receptionist'], ['Laboratory Technician'], ['Pharmacist']]) {
    assert.throws(() => reportScope({ roles, permissions: ['reports.read'] }, 'summary'), { status: 403 })
  }
  assert.throws(() => reportScope({ roles: ['Hospital Administrator'], permissions: [] }, 'summary'), { status: 403 })
  assert.throws(() => reportScope({ roles: ['Super Admin'], permissions: ['reports.read', 'reports.export'] }, 'export'), { status: 403 })
})

test('CSV escapes delimiters, quotes, newlines and formula prefixes', () => {
  const line = { from: '2024-01-01', to: '2024-01-01', patients: 1, appointments: 1, revenue: '0.10' }
  for (const specialty of ['=1', ' +1', '-1', '@A', '\t=1', '\rtest', '\nA', '＝A']) {
    const content = csv({ series: [line], departments: [{ specialty, appointments: 1 }] })
    assert.ok(content.includes('"' + "'" + specialty + '"'))
  }
  assert.ok(csv({ series: [line], departments: [{ specialty: 'A,"B"\nC', appointments: 1 }] }).includes('"A,""B""\nC"'))
  assert.doesNotThrow(() => csv({ series: Array(maxRows).fill(line), departments: [] }))
  assert.throws(() => csv({ series: Array(maxRows + 1).fill(line), departments: [] }), { status: 413 })
  const sample = specialty => csv({ series: [line], departments: [{ specialty, appointments: 1 }] })
  const remaining = maxBytes - Buffer.byteLength(sample(''))
  assert.equal(Buffer.byteLength(sample('a'.repeat(remaining))), maxBytes)
  assert.throws(() => sample('é'.repeat(Math.ceil(remaining / 2) + 1)), { status: 413 })
})
