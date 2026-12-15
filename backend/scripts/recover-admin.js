import { readFileSync } from 'node:fs'
import { privateQuestion } from './private-question.js'
import { parseEnv } from 'node:util'
import { createPool } from '../src/config/database.js'
import { readEnvironment } from '../src/config/environment.js'
import { adminEmail, ownerUrl, recoverAdmin, RecoveryError } from '../src/modules/authentication/development-recovery.js'

function loadFile(name) {
  try {
    return parseEnv(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new RecoveryError('Unable to read local database configuration.')
  }
}

async function prompt() {
  try {
    const first = await privateQuestion('New password (hidden): ')
    const confirmation = await privateQuestion('Confirm password (hidden): ')
    return { first, confirmation }
  } catch {
    throw new RecoveryError('Recovery cancelled.')
  }
}

async function main() {
  if (process.argv.length !== 2 || !process.stdin.isTTY || !process.stdout.isTTY) {
    throw new RecoveryError('Run interactively without arguments or redirected input.')
  }
  const local = loadFile('.env')
  if ([process.env.NODE_ENV, local.NODE_ENV].some(mode => mode !== undefined && mode !== 'development') ||
      (process.env.NODE_ENV ?? local.NODE_ENV) !== 'development') {
    throw new RecoveryError('Recovery requires explicit NODE_ENV=development.')
  }
  const env = { ...local, ...process.env }
  const settings = readEnvironment(env)
  if (!env.MIGRATION_DATABASE_URL) {
    const migration = loadFile('.env.postgres-migration')
    if (migration.NODE_ENV !== undefined && migration.NODE_ENV !== 'development') {
      throw new RecoveryError('The migration environment is not development.')
    }
    env.MIGRATION_DATABASE_URL = migration.MIGRATION_DATABASE_URL
  }
  const pool = createPool(ownerUrl(settings, env))
  try {
    console.log('Development recovery for ' + adminEmail + ' only. Press Ctrl+C to cancel.')
    console.log('Minimum ' + settings.PASSWORD_MIN_LENGTH + ' characters, maximum 72 UTF-8 bytes.')
    await recoverAdmin(pool, settings, prompt)
    console.log('Password updated. Previous sessions and reset links revoked. Sign in again.')
  } finally {
    await pool.end()
  }
}

main().catch(error => {
  console.error(error instanceof RecoveryError ? error.message : 'Recovery failed. Check local configuration, PostgreSQL and owner access.')
  process.exitCode = 1
})
