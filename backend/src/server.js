import { createServer } from 'node:https'
import { createSecureContext } from 'node:tls'
import { localhostTls } from '../../localhost-tls.mjs'
import { createApp } from './app.js'
import { createPool, databaseErrorMessage } from './config/database.js'
import { readEnvironment } from './config/environment.js'
import { loopbackListener, reportListener } from './config/listener.js'

const settings = readEnvironment(process.env)
const listener = await loopbackListener(settings)
if (listener === 'free') {
  const tls = localhostTls(process.env, process.cwd())
  createSecureContext(tls)
  await start(tls)
} else {
  reportListener(settings.PORT, listener)
}

async function start(tls) {
  const pool = createPool(settings.DATABASE_URL)
  const reportPool = settings.REPORT_DATABASE_URL && createPool(settings.REPORT_DATABASE_URL)
  reportPool?.on('error', () => console.error(JSON.stringify({ event: 'report_pool_error' })))
  const closePools = () => Promise.all([pool.end(), reportPool?.end()])
  pool.on('error', () => console.error(JSON.stringify({ event: 'database_pool_error' })))
  const connected = await pool.query('SELECT 1').then(() => true, error => {
    console.error(databaseErrorMessage(error, 'DATABASE_URL'))
    return false
  })
  if (!connected) {
    await closePools()
    process.exitCode = 1
  } else try {
    const app = await createApp({ pool, reportPool, settings, localUi: process.argv.includes('--local-ui') })
    const server = createServer(tls, app)
    server.once('listening', () => console.log(`CarePlus HTTPS API listening at https://127.0.0.1:${settings.PORT}.`))
    server.requestTimeout = 15000
    server.headersTimeout = 10000
    server.on('error', async error => {
      if (error.code === 'EADDRINUSE') {
        reportListener(settings.PORT, await loopbackListener(settings))
      } else if (error.code === 'EACCES') {
        console.error(`CarePlus could not bind to loopback port ${settings.PORT}. Check local port permissions or reservations.`)
      } else {
        console.error(`The API listener failed on loopback port ${settings.PORT}.`)
      }
      await closePools()
      if (error.code !== 'EADDRINUSE') process.exitCode = 1
    })
    server.listen(settings.PORT, '127.0.0.1')
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => server.close(closePools))
    }
  } catch {
    console.error('CarePlus failed to initialize the API.')
    await closePools()
    process.exitCode = 1
  }
}
