import { setTimeout as delay } from 'node:timers/promises'
import { databaseErrorMessage } from '../src/config/database.js'

const transientCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '57P02', '57P03'])
// pg and pg-pool also report connection interruptions without a code.
const transientMessages = new Set([
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'timeout expired',
  'timeout exceeded when trying to connect',
])

export async function waitForPostgres(pool, launch) {
  const deadline = Date.now() + 60000
  let launched = false
  do {
    try {
      await pool.query('SELECT 1')
      return
    } catch (error) {
      const retry = error.code ? transientCodes.has(error.code) : transientMessages.has(error.message)
      if (!retry) throw new Error(databaseErrorMessage(error, 'DATABASE_URL'))
      if (!launched && error.code === 'ECONNREFUSED') {
        launch()
        launched = true
      }
    }
    await delay(500)
  } while (Date.now() < deadline)
  throw new Error('Portable PostgreSQL did not become ready within 60 seconds. Check backend/.env.postgres/careplus-startup.log.')
}
