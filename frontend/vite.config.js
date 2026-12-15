import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { Agent } from 'node:https'
import { readFileSync, existsSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { loopbackListener } from '../backend/src/config/listener.js'
import { apiTrust, localhostTls } from '../localhost-tls.mjs'

function backendSettings() {
  const file = new URL('../backend/.env', import.meta.url)
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
}

export function backendTrust(settings = backendSettings()) {
  const cert = process.env.CAREPLUS_TLS_CERT ?? settings.CAREPLUS_TLS_CERT
  return apiTrust({ CAREPLUS_TLS_CERT: cert }, fileURLToPath(new URL('../backend/', import.meta.url)))
}

const frontendDir = fileURLToPath(new URL('.', import.meta.url))

// During a local API restart, probe without credentials before forwarding the
// original auth request once. Never replay a login or a rotating refresh token.
export async function waitForLocalAuth(request, port, trust) {
  if (request.method !== 'POST' || !request.url.startsWith('/api/v1/auth/')) return
  const settings = { PORT: port, CORS_ORIGIN: 'https://localhost:5173' }
  const deadline = Date.now() + 9000
  while (!request.destroyed && Date.now() < deadline) {
    if (await loopbackListener(settings, trust) !== 'free') return
    await delay(300)
  }
}

export default defineConfig(({ command, mode }) => {
  const shared = { esbuild: { jsx: 'automatic' } }
  if (command === 'build' && mode === 'local-https') {
    return {
      ...shared,
      define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1') },
      build: { outDir: 'dist-local' },
    }
  }
  if (command !== 'serve') return shared
  const env = loadEnv(mode, frontendDir, ['CAREPLUS_TLS_', 'CAREPLUS_API_PORT'])
  const tls = localhostTls(env, frontendDir)
  const backend = backendSettings()
  const apiPort = Number(env.CAREPLUS_API_PORT ?? backend.PORT ?? '3000')
  const trust = backendTrust(backend)
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535 || apiPort === 5173) {
    throw new Error('Set CAREPLUS_API_PORT to a valid loopback API port other than the frontend port 5173.')
  }
  const localServer = {
    host: 'localhost', port: 5173, strictPort: true,
    https: tls,
    headers: { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,pfx,p12}', '**/.git/**', '**/.tls/**', '**/backend/**'] },
    proxy: {
      '/api/v1': {
        target: `https://127.0.0.1:${apiPort}`,
        secure: true,
        agent: new Agent(trust),
        bypass: request => waitForLocalAuth(request, apiPort, trust),
        changeOrigin: true,
        configure(proxy) {
          proxy.on('error', (_error, _request, response) => {
            if (typeof response?.writeHead !== 'function' || response.headersSent || response.writableEnded) return
            const requestId = randomUUID()
            response.writeHead(503, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              'X-Request-Id': requestId,
            }).end(JSON.stringify({
              error: {
                code: 'API_UNAVAILABLE',
                message: `Cannot reach the local CarePlus HTTPS API on port ${apiPort}. Check the API terminal and localhost certificate trust.`,
                requestId,
              },
            }))
          })
        },
      },
    },
  }
  return { ...shared, server: localServer, preview: localServer }
})
