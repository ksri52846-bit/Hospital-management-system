import assert from 'node:assert/strict'
import test from 'node:test'
import { activateDoctor, checkDevelopment, doctorId, ActivationError } from '../scripts/doctor-activation.js'
import { adminEmail } from '../src/modules/authentication/development-recovery.js'

test('Doctor activation requires explicit local development settings', () => {
  const settings = { NODE_ENV: 'development', DATABASE_URL: 'postgresql://app@127.0.0.1:5432/careplus_dev',
    CORS_ORIGIN: 'https://localhost:5173' }
  checkDevelopment(settings)
  assert.throws(() => checkDevelopment(settings, 'production'), ActivationError)
  for (const change of [{ NODE_ENV: 'production' }, { NODE_ENV: undefined }, { DATABASE_URL: settings.DATABASE_URL + '?host=remote.invalid' },
    { DATABASE_URL: settings.DATABASE_URL.replace('careplus_dev', 'production') }, { CORS_ORIGIN: 'https://remote.invalid' }]) {
    assert.throws(() => checkDevelopment({ ...settings, ...change }), ActivationError)
  }
})

test('ineligible accounts and unverified administrators cannot submit activation', async () => {
  const pending = { id: doctorId, active: false, pendingRegistration: true, roles: [{ name: 'Doctor' }] }
  const admin = { email: adminEmail, roles: ['Super Admin'], permissions: ['users.activate', 'users.read'] }
  for (const [identity, target] of [
    [{ ...admin, roles: ['Nurse'] }, pending], [{ ...admin, permissions: [] }, pending],
    [admin, { ...pending, id: 'another-doctor' }], [admin, { ...pending, active: true }],
    [admin, { ...pending, pendingRegistration: false }], [admin, { ...pending, roles: [{ name: 'Nurse' }] }],
    [admin, { ...pending, roles: [...pending.roles, { name: 'Nurse' }] }], [admin, pending],
  ]) {
    const paths = []
    await assert.rejects(activateDoctor({
      ask: async () => 'cancel', verifySession: async () => identity,
      api: async path => { paths.push(path); return { data: target } },
    }), ActivationError)
    assert.equal(paths.at(-1), '/auth/logout')
    assert.ok(!paths.some(path => path.endsWith('/actions')))
  }
})
