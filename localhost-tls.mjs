import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function localTrust(cert) {
  requireTlsVerification()
  return { ca: cert, allowPartialTrustChain: true, rejectUnauthorized: true }
}

export function apiTrust(env, directory) {
  const file = env.CAREPLUS_TLS_CERT
    ? resolve(directory, env.CAREPLUS_TLS_CERT)
    : new URL('./frontend/.tls/localhost.pem', import.meta.url)
  return localTrust(readFileSync(file))
}

export function requireTlsVerification() {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('Remove NODE_TLS_REJECT_UNAUTHORIZED=0 before starting CarePlus.')
  }
}

export function localhostTls({ CAREPLUS_TLS_CERT, CAREPLUS_TLS_KEY }, directory) {
  requireTlsVerification()
  if (Boolean(CAREPLUS_TLS_CERT) !== Boolean(CAREPLUS_TLS_KEY)) {
    throw new Error('Set both CAREPLUS_TLS_CERT and CAREPLUS_TLS_KEY. See README.md.')
  }

  try {
    const cert = readFileSync(CAREPLUS_TLS_CERT ? resolve(directory, CAREPLUS_TLS_CERT) : new URL('./frontend/.tls/localhost.pem', import.meta.url))
    const key = readFileSync(CAREPLUS_TLS_KEY ? resolve(directory, CAREPLUS_TLS_KEY) : new URL('./frontend/.tls/localhost-key.pem', import.meta.url))
    const leaf = new X509Certificate(cert)
    const now = Date.now()
    if (!leaf.checkHost('localhost', { subject: 'never' }) || !leaf.checkIP('127.0.0.1') || !leaf.checkIP('::1') ||
        now < Date.parse(leaf.validFrom) || now >= Date.parse(leaf.validTo)) {
      throw new Error('Invalid local certificate')
    }
    return { cert, key, minVersion: 'TLSv1.2' }
  } catch {
    throw new Error('Load a valid localhost TLS certificate and key with SANs for localhost, 127.0.0.1, and ::1. See README.md.')
  }
}
