import { spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPool } from '../src/config/database.js'
import { waitForPostgres } from './wait-for-postgres.js'

async function startLocalPostgres(executable) {
  const url = new URL(process.env.DATABASE_URL)
  if (process.platform !== 'win32' || url.hostname !== '127.0.0.1' ||
      url.port !== '5432' || url.pathname !== '/careplus_dev' || url.search || url.hash) {
    throw new Error('Portable PostgreSQL startup requires the Windows CarePlus development database at 127.0.0.1:5432.')
  }

  const pool = createPool(process.env.DATABASE_URL)
  try {
    await waitForPostgres(pool, () => launchPostgres(executable))
  } finally {
    await pool.end()
  }
}

function launchPostgres(executable) {
  const dataDirectory = join(process.cwd(), '.env.postgres')
  if (readFileSync(join(dataDirectory, 'PG_VERSION'), 'utf8').trim() !== '17') {
    throw new Error('Portable PostgreSQL startup requires the existing PostgreSQL 17 data directory.')
  }
  const log = openSync(join(dataDirectory, 'careplus-startup.log'), 'a')
  try {
    const postgres = spawn(executable, ['-D', dataDirectory, '-h', '127.0.0.1', '-p', '5432'], {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    })
    postgres.on('error', () => console.error('Could not launch portable PostgreSQL. Check CAREPLUS_DEV_POSTGRES_EXE.'))
    postgres.unref()
  } finally {
    closeSync(log)
  }
}

if (process.env.CAREPLUS_DEV_POSTGRES_EXE) {
  try {
    await startLocalPostgres(process.env.CAREPLUS_DEV_POSTGRES_EXE)
  } catch (error) {
    console.error(error.code ? 'Could not access the portable PostgreSQL data directory or startup log.' :
      error instanceof TypeError ? 'Check DATABASE_URL in backend/.env.' : error.message)
    process.exitCode = 1
  }
}
