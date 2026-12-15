import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import jwt from 'jsonwebtoken'
import { randomToken, credentials, password } from '../src/modules/authentication/credentials.js'

const settings = {
  JWT_SECRET: randomToken(), JWT_ISSUER: 'careplus-test', JWT_AUDIENCE: 'careplus-test-web', ACCESS_TOKEN_SECONDS: 60,
}
test('access JWTs are bound to session and subject and reject expired or alternate claims', () => {
  const user = randomUUID()
  const session = randomUUID()
  const tokens = credentials(settings)
  assert.equal(tokens.decodeAccess(tokens.access(user, session)).sid, session)
  for (const overrides of [{ expiresIn: -5 }, { issuer: 'wrong' }, { audience: 'wrong' }, { algorithm: 'HS384' }]) {
    const access = jwt.sign({ sid: session }, settings.JWT_SECRET, {
      issuer: settings.JWT_ISSUER, audience: settings.JWT_AUDIENCE, expiresIn: 60, subject: user, ...overrides,
    })
    assert.throws(() => tokens.decodeAccess(access), { status: 401 })
  }
})
test('refresh credentials authenticate their session binding and persistence mode', () => {
  const id = randomUUID()
  const tokens = credentials(settings)
  const cookie = tokens.refresh(id, true)
  assert.deepEqual(tokens.decodeRefresh(cookie), { id, remember: true })
  assert.equal(tokens.decodeRefresh(cookie.replace('.1.', '.0.')), null)
  assert.notEqual(tokens.refresh(id, true), cookie)
})
test('bcrypt input limits apply to bytes rather than UTF-16 length', () => {
  assert.equal(password.safeParse('é'.repeat(36)).success, true)
  assert.equal(password.safeParse('é'.repeat(37)).success, false)
  assert.equal(password.safeParse('abc\0def').success, false)
})
