import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { createApp } from '../src/app.js'
import { developmentMailer } from '../src/modules/authentication/gmail.js'
import { errorHandler, requestContext } from '../src/middleware/http.js'

test('unapproved or incomplete email configuration blocks password delivery', async t => {
  const settings = { NODE_ENV: 'development', CORS_ORIGIN: 'https://localhost:5173',
    JWT_SECRET: 'test-only-secret-for-email', BCRYPT_COST: 4 }
  const credentials = { GMAIL_SMTP_USER: 'sender@example.invalid', GMAIL_SMTP_APP_PASSWORD: 'x'.repeat(16) }
  assert.equal(developmentMailer({ ...settings, ...credentials }), null)
  assert.equal(developmentMailer({ ...settings, GMAIL_SMTP_APPROVED: 'true' }), null)
  assert.equal(developmentMailer({ ...credentials, NODE_ENV: 'production', GMAIL_SMTP_APPROVED: 'true' }), null)
  const server = (await createApp({ settings })).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/auth/forgot-password', {
    method: 'POST', headers: { Origin: settings.CORS_ORIGIN, 'X-CarePlus-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'staff@example.invalid' }),
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'RESET_DELIVERY_UNAVAILABLE')
})

test('HSTS is restricted to production responses on the shared API', async t => {
  for (const mode of ['development', 'production']) {
    const app = await createApp({ localUi: mode === 'production', settings: {
      NODE_ENV: mode, JWT_SECRET: 'test-only-secret-for-security-headers', BCRYPT_COST: 4,
      CORS_ORIGIN: 'https://localhost:5173',
    } })
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
    const page = await fetch(`http://127.0.0.1:${server.address().port}/login`)
    assert.equal(page.status, 404)
    assert.equal((await page.json()).error.code, 'NOT_FOUND')
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1`)
    assert.equal(response.status, 404)
    assert.equal(response.headers.get('strict-transport-security'), mode === 'production' ? 'max-age=31536000' : null)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    await response.body.cancel()
  }
})

test('invalid HTTP input returns a safe, correlated error', async t => {
  const app = express()
  app.use(requestContext, express.json({ limit: '16kb' }))
  app.post('/users/:id', (_req, res) => res.status(204).end())
  app.use(errorHandler)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  const cases = [
    ['/users/example', 'application/json; charset=iso-8859-1', '{}', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['/users/example', 'application/json', '{', 400, 'INVALID_JSON'],
    ['/users/example', 'application/json', JSON.stringify('a'.repeat(16384)), 413, 'REQUEST_TOO_LARGE'],
    ['/users/%E0', 'application/json', '{}', 400, 'INVALID_REQUEST'],
  ]
  for (const [path, contentType, body, status, code] of cases) {
    const response = await fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': contentType }, body,
    })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const { error } = await response.json()
    assert.equal(error.code, code)
    assert.equal(error.requestId, response.headers.get('x-request-id'))
    assert.ok(error.requestId)
    assert.deepEqual(Object.keys(error).sort(), ['code', 'message', 'requestId'])
  }
})

test('errors after headers are sent close the response and redact diagnostics', t => {
  const log = t.mock.method(console, 'error', () => {})
  const destroy = t.mock.fn()
  const next = t.mock.fn()
  errorHandler(new Error('private diagnostic'), { requestId: 'test-request' },
    { headersSent: true, destroy }, next)
  assert.deepEqual(destroy.mock.calls.map(call => call.arguments), [[]])
  assert.equal(next.mock.callCount(), 0)
  assert.deepEqual(log.mock.calls.map(call => JSON.parse(call.arguments[0])),
    [{ event: 'response_interrupted', requestId: 'test-request' }])
})
