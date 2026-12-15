import { get } from 'node:https'
import { apiTrust } from '../../../localhost-tls.mjs'

export async function loopbackListener({ PORT, CORS_ORIGIN }, trust = apiTrust(process.env, process.cwd())) {
  try {
    const response = await new Promise((resolve, reject) => get(`https://127.0.0.1:${PORT}/api/v1`, {
      ...trust,
      signal: AbortSignal.timeout(2000),
      headers: { Origin: CORS_ORIGIN },
    }, resolve).on('error', reject))
    const length = Number(response.headers['content-length'])
    const requestId = response.headers['x-request-id']
    if (response.statusCode === 404 && requestId && length > 0 && length <= 512 &&
        response.headers['access-control-allow-origin'] === CORS_ORIGIN) {
      // Recognize existing versions through their unauthenticated, unaudited 404 response.
      let body = ''
      for await (const chunk of response.setEncoding('utf8')) body += chunk
      const { error } = JSON.parse(body)
      if (error?.code === 'NOT_FOUND' && error.requestId === requestId &&
          error.message === 'The requested resource was not found.') return 'careplus'
    } else {
      response.destroy()
    }
    return 'occupied'
  } catch (error) {
    return error.code === 'ECONNREFUSED' ? 'free' : 'occupied'
  }
}

export function reportListener(port, listener) {
  if (listener === 'careplus') {
    console.log(`Using the existing CarePlus HTTPS API at https://127.0.0.1:${port}.`)
  } else {
    console.error(`Loopback port ${port} did not present a trusted CarePlus HTTPS listener. Check the running process and its TLS certificate.`)
    console.error('If upgrading from the HTTP API, stop it in its original terminal. See the README for using an alternate HTTPS port.')
    process.exitCode = 1
  }
}
