import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { loopbackListener } from '../backend/src/config/listener.js'
import { get } from 'node:https'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { resolveConfig } from 'vite'
import { backendTrust } from './vite.config.js'
import { localTrust } from '../localhost-tls.mjs'

const args = process.argv.slice(2)
const configOptions = { configLoader: 'native' }

async function startApi() {
  const cwd = new URL('../backend/', import.meta.url)
  const file = new URL('.env', cwd)
  const port = process.env.PORT ?? (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')).PORT : undefined) ?? '3000'
  process.env.CAREPLUS_API_PORT = port
  const { server } = await resolveConfig(configOptions, 'serve')
  const settings = { PORT: Number(port), CORS_ORIGIN: `https://localhost:${server.port}` }
  const api = spawn(process.execPath, [
    '--use-system-ca', '--env-file-if-exists=.env', 'scripts/dev.js', '--once',
  ], { cwd, stdio: 'inherit' })
  let failed = false
  api.once('error', () => { failed = true })
  const deadline = Date.now() + 75000
  while (!failed && Date.now() < deadline) {
    if (api.exitCode || api.signalCode) break
    if (await loopbackListener(settings, backendTrust()) === 'careplus') return api
    if (api.exitCode === 0) break
    await delay(300)
  }
  api.kill()
  throw new Error(`CarePlus API on port ${port} failed its HTTPS startup check. Check the API output, certificate trust and CORS_ORIGIN.`)
}

async function existingFrontend() {
  const { server } = await resolveConfig(configOptions, 'serve')
  if (server.host !== 'localhost' || !server.https) return null
  const origin = `https://${server.host}:${server.port}`
  return new Promise(resolve => {
    const request = get(origin + '/login', {
      ...localTrust(server.https.cert),
      signal: AbortSignal.timeout(2000),
    }, response => {
      if (response.statusCode !== 200 || !response.headers['content-type']?.startsWith('text/html')) {
        response.destroy()
        resolve(null)
        return
      }
      let html = ''
      response.setEncoding('utf8')
      response.on('data', chunk => {
        html += chunk
        if (html.length > 16384) {
          response.destroy()
          resolve(null)
        }
      })
      response.on('error', () => resolve(null))
      response.on('end', () => resolve(
        html.includes('<title>CarePlus | Access administration</title>') &&
        html.includes('/@vite/client') && html.includes('/src/app/main.jsx') ? origin : null,
      ))
    })
    request.on('error', error => {
      if (['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'DEPTH_ZERO_SELF_SIGNED_CERT',
        'SELF_SIGNED_CERT_IN_CHAIN', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(error.code)) {
        console.error(`The HTTPS listener on port ${server.port} presented an invalid or untrusted certificate. See the localhost TLS setup in README.md.`)
        process.exitCode = 1
        resolve(false)
      } else resolve(null)
    })
  })
}

const combined = args[0] === '--with-api'
if (combined) args.shift()
const api = combined ? await startApi() : null
const existing = args.length === 0 ? await existingFrontend() : null
if (existing) {
  console.log(`Using the existing CarePlus frontend at ${existing}.`)
} else if (existing !== false) {
  const require = createRequire(import.meta.url)
  const vite = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js')
  const child = spawn(process.execPath, ['--use-system-ca', vite, '--configLoader', configOptions.configLoader, ...args], { stdio: 'inherit' })
  child.once('close', () => api?.kill())
  api?.once('exit', code => {
    if (code !== 0) child.kill()
  })
  child.on('error', () => { process.exitCode = 1 })
  child.on('exit', code => { process.exitCode = code ?? 1 })
} else api?.kill()
