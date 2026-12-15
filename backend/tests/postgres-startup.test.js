import assert from 'node:assert/strict'
import test from 'node:test'
import { waitForPostgres } from '../scripts/wait-for-postgres.js'

test('portable database launches once and tolerates interruptions during recovery', async () => {
  const failures = [
    { code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }, { code: '57P03' },
    { code: 'ECONNRESET' }, new Error('Connection terminated unexpectedly'),
    new Error('Connection terminated due to connection timeout'),
  ]
  let launches = 0
  const pool = { async query(sql) {
    assert.equal(sql, 'SELECT 1')
    if (failures.length) throw failures.shift()
  } }
  await waitForPostgres(pool, () => { launches++ })
  assert.equal(launches, 1)
  assert.equal(failures.length, 0)
})

test('login failures stop immediately without launching or exposing the driver message', async () => {
  let attempts = 0
  const pool = { async query() {
    attempts++
    throw Object.assign(new Error('private detail'), { code: '28P01' })
  } }
  await assert.rejects(waitForPostgres(pool, assert.fail), error =>
    error.message.includes('rejected the login') && !error.message.includes('private detail'))
  assert.equal(attempts, 1)
})
