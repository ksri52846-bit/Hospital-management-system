import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer, get } from 'node:https'
import { once } from 'node:events'
import { localhostTls, localTrust } from '../../localhost-tls.mjs'
import { loopbackListener } from '../../backend/src/config/listener.js'
import config, { waitForLocalAuth } from '../vite.config.js'

const available = ['localhost.pem', 'localhost-key.pem'].every(name =>
  existsSync(new URL('../.tls/' + name, import.meta.url)))

test('auth waits for a restarting API using only unauthenticated probes', { skip: !available }, async t => {
  const tls = localhostTls({}, process.cwd())
  const probes = []
  const server = createServer(tls, (request, response) => {
    probes.push([request.method, request.url, request.headers.cookie, request.headers.authorization])
    response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  server.close()
  await once(server, 'close')
  t.after(() => server.close())
  const request = { method: 'POST', url: '/api/v1/auth/refresh' }
  const pending = waitForLocalAuth(request, port, localTrust(tls.cert))
  const timer = setTimeout(() => server.listen(port, '127.0.0.1'), 150)
  t.after(() => clearTimeout(timer))
  await pending
  assert.deepEqual(probes, [['GET', '/api/v1', undefined, undefined]])
})

test('local proxy verifies HTTPS and startup rejects a non-CarePlus response', {
  skip: !available || Boolean(process.env.CAREPLUS_TLS_CERT),
}, async t => {
  const tls = localhostTls({}, process.cwd())
  const server = createServer(tls, (_, response) => response.writeHead(401).end())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const PORT = server.address().port
  const { agent, secure } = config({ command: 'serve', mode: 'development' }).server.proxy['/api/v1']
  t.after(() => agent.destroy())
  assert.equal(secure, true)
  assert.equal(agent.options.rejectUnauthorized, true)
  const response = await new Promise((resolve, reject) =>
    get(`https://127.0.0.1:${PORT}/api/v1/reports/trends`, { agent }, resolve).on('error', reject))
  response.resume()
  assert.equal(response.statusCode, 401)
  assert.equal(await loopbackListener({ PORT, CORS_ORIGIN: 'https://localhost:5173' }, localTrust(tls.cert)), 'occupied')
})
