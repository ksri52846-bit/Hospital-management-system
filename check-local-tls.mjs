import { createPrivateKey, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { localhostTls, requireTlsVerification } from './localhost-tls.mjs'

requireTlsVerification()
const filesOnly = process.argv[2] === '--files-only'
const port = filesOnly ? 3001 : Number(process.argv[2] ?? 3001)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
const pem = readFileSync(new URL('./frontend/.tls/careplus-local-ca.pem', import.meta.url), 'utf8')
if (!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(pem)) {
  throw Error('Expected exactly one public CA certificate.')
}
const ca = new X509Certificate(pem)
const { cert, key } = localhostTls({}, process.cwd())
const leaf = new X509Certificate(cert)
const current = cert => Date.parse(cert.validFrom) <= Date.now() && Date.now() < Date.parse(cert.validTo)
if (!ca.ca || ca.subject !== 'CN=CarePlus Local TLS CA' || ca.issuer !== ca.subject ||
    !ca.verify(ca.publicKey) || !current(ca) || leaf.ca ||
    !leaf.keyUsage?.includes('1.3.6.1.5.5.7.3.1') || !leaf.checkIssued(ca) ||
    !leaf.verify(ca.publicKey) || !leaf.checkPrivateKey(createPrivateKey(key))) {
  throw Error('Local certificate validation failed.')
}
if (filesOnly) {
  console.log(ca.fingerprint256.replaceAll(':', ''))
} else {
  console.log('CarePlus CA SHA-256', ca.fingerprint256)
  await checkListener()
}

async function checkListener() {
  const origin = 'https://127.0.0.1:' + port
  try {
    const get = path => fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    const page = await get('/login')
    if (page.status !== 200 || !(await page.text()).includes('<title>CarePlus')) {
      throw Error('Start the single listener with npm.cmd run local.')
    }
    const api = await get('/api/v1/roles')
    if (api.status !== 401 || (await api.json()).error?.code !== 'UNAUTHENTICATED') {
      throw Error('Unexpected signed-out API response.')
    }
    console.log('Verified login page and protected API at ' + origin)
  } catch (error) {
    console.error('CarePlus HTTPS check failed.', error.cause?.code || error.message)
    process.exitCode = 1
  }
}
