import assert from 'node:assert/strict'
import test from 'node:test'
import { ownerUrl, recoverAdmin, RecoveryError } from '../src/modules/authentication/development-recovery.js'

const settings = {
  NODE_ENV: 'development', DATABASE_URL: 'postgresql://app@127.0.0.1:5432/careplus_dev',
  PASSWORD_MIN_LENGTH: 12, BCRYPT_COST: 10,
}
const owner = 'postgresql://owner@127.0.0.1:5432/careplus_dev'

test('development recovery rejects other environments and database targets', () => {
  const check = (url, mode) => ownerUrl(settings, { MIGRATION_DATABASE_URL: url, NODE_ENV: mode })
  assert.equal(check(owner, 'development'), owner)
  for (const mode of [undefined, 'test', 'production']) assert.throws(() => check(owner, mode), RecoveryError)
  for (const url of [undefined, settings.DATABASE_URL, owner.replace('127.0.0.1', 'remote.invalid'),
    owner.replace('5432', '5433'), owner.replace('careplus_dev', 'careplus_prod'), owner + '?host=remote.invalid']) {
    assert.throws(() => check(url, 'development'), RecoveryError)
  }
})

test('recovery refuses production, non-owners and missing or ineligible accounts before prompting', async () => {
  const prompt = () => assert.fail('unexpected prompt')
  await assert.rejects(recoverAdmin(null, { ...settings, NODE_ENV: 'production' }, prompt), RecoveryError)
  for (const ownerCount of [0, 1]) {
    const results = [{ rowCount: ownerCount }, { rowCount: 0 }]
    await assert.rejects(recoverAdmin({ query: async () => results.shift() }, settings, prompt),
      ownerCount ? /Super Admin was not found/ : /database-owner/)
  }
})

test('mismatched, short and oversized input never starts a write transaction', async () => {
  const pool = { query: async () => ({ rowCount: 1, rows: [{ id: 'synthetic', version: 1 }] }) }
  for (const [first, confirmation] of [['x', 'y'], ['x', 'x'], ['x'.repeat(73), 'x'.repeat(73)]]) {
    await assert.rejects(recoverAdmin(pool, settings, async () => ({ first, confirmation })), RecoveryError)
  }
})
