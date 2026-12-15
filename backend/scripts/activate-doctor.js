import { readFileSync } from 'node:fs'
import { setDefaultCACertificates } from 'node:tls'
import { parseEnv } from 'node:util'
import { requireTlsVerification } from '../../localhost-tls.mjs'
import { createPool } from '../src/config/database.js'
import { readEnvironment } from '../src/config/environment.js'
import { createAuth } from '../src/modules/authentication/service.js'
import { getIdentity } from '../src/modules/users/repository.js'
import { activateDoctor, ActivationError, checkDevelopment } from './doctor-activation.js'
import { privateQuestion } from './private-question.js'

async function main() {
  if (process.argv.length !== 2 || !process.stdin.isTTY || !process.stdout.isTTY) {
    throw new ActivationError('Run interactively without arguments or redirected input.')
  }
  const local = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'))
  const env = { ...local, ...process.env }
  if (env.NODE_ENV !== 'development') throw new ActivationError('Explicit NODE_ENV=development is required.')
  const settings = readEnvironment(env)
  checkDevelopment(settings, local.NODE_ENV)
  requireTlsVerification()
  setDefaultCACertificates([readFileSync(new URL('../../frontend/.tls/careplus-local-ca.pem', import.meta.url), 'utf8')])
  const base = 'https://127.0.0.1:' + settings.PORT + '/api/v1'
  const headers = { Origin: settings.CORS_ORIGIN, 'X-CarePlus-Request': '1' }
  const probe = await fetch(base, { headers, redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (probe.status !== 404 || probe.headers.has('strict-transport-security') ||
      probe.headers.get('access-control-allow-origin') !== settings.CORS_ORIGIN ||
      (await probe.json()).error?.code !== 'NOT_FOUND') {
    throw new ActivationError('Start the local development API with npm.cmd run api.')
  }
  async function api(path, { body, accessToken, cookie }) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { ...headers, ...(body && { 'Content-Type': 'application/json' }),
        ...(accessToken && { Authorization: 'Bearer ' + accessToken }), ...(cookie && { Cookie: cookie }) },
      body: body && JSON.stringify(body),
    })
    if (!response.ok) throw new ActivationError('CarePlus rejected the request (HTTP ' + response.status + '). Check credentials and account status.')
    if (response.status === 204) return
    return { data: (await response.json()).data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const pool = createPool(settings.DATABASE_URL)
  try {
    const auth = await createAuth({ pool, settings, identities: { getIdentity } })
    console.log('Pending Doctor e8b7fdbc only. Verify the staff identity before confirming. Ctrl+C cancels the prompt.')
    await activateDoctor({ api, ask: privateQuestion, minimum: settings.PASSWORD_MIN_LENGTH,
      verifySession: token => auth.authenticate('Bearer ' + token) })
    console.log('Doctor activated. Sign in with the Doctor email and new password to open the Staff Portal.')
  } finally {
    await pool.end()
  }
}

main().catch(error => {
  console.error(error instanceof ActivationError ? error.message :
    error.name === 'AbortError' ? 'Activation cancelled.' : 'Could not confirm activation. Check the local API, TLS and account status.')
  process.exitCode = 1
})
