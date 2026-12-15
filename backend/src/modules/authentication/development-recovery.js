import { randomUUID } from 'node:crypto'
import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { lockAdminChanges, updateUser } from '../users/repository.js'
import { hashPassword, password } from './credentials.js'
import { invalidateResets, revokeAll } from './repository.js'
import { isLocalOwner, recoveryTarget, useRecoverySchema } from './recovery-repository.js'
import { adminEmail } from './admin.js'

export { adminEmail }
export class RecoveryError extends Error {}

export function ownerUrl(settings, env) {
  if (settings.NODE_ENV !== 'development' || env.NODE_ENV !== 'development') {
    throw new RecoveryError('Recovery requires explicit NODE_ENV=development.')
  }
  const runtime = URL.parse(settings.DATABASE_URL)
  const owner = URL.parse(env.MIGRATION_DATABASE_URL)
  for (const url of [runtime, owner]) {
    if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.username ||
        url.hostname !== '127.0.0.1' || url.port !== '5432' || url.pathname !== '/careplus_dev' ||
        url.search || url.hash) {
      throw new RecoveryError('Both database URLs must point to 127.0.0.1:5432/careplus_dev without options.')
    }
  }
  if (decodeURIComponent(runtime.username) === decodeURIComponent(owner.username)) {
    throw new RecoveryError('Use a separate database owner connection.')
  }
  return owner.href
}

async function checkedTarget(client, lock) {
  if (!await isLocalOwner(client)) throw new RecoveryError('Direct local database-owner access is required.')
  const account = await recoveryTarget(client, adminEmail, lock)
  if (!account) throw new RecoveryError('The existing active development Super Admin was not found.')
  return account
}

export async function recoverAdmin(pool, settings, prompt) {
  if (settings.NODE_ENV !== 'development') throw new RecoveryError('Development only.')
  const initial = await checkedTarget(pool, false)
  // No database locks are held while the operator types or bcrypt runs.
  const { first, confirmation } = await prompt()
  if (first !== confirmation) throw new RecoveryError('Passwords did not match.')
  if (!password.safeParse(first).success || [...first].length < settings.PASSWORD_MIN_LENGTH) {
    throw new RecoveryError('Password does not meet the configured length or character requirements.')
  }
  const passwordHash = await hashPassword(first, settings)
  await transaction(pool, async client => {
    await useRecoverySchema(client)
    await lockAdminChanges(client)
    const account = await checkedTarget(client, true)
    if (account.id !== initial.id || account.version !== initial.version) {
      throw new RecoveryError('The account changed. Review it before retrying.')
    }
    if ((await updateUser(client, account.id, { passwordHash })).rowCount !== 1) {
      throw new RecoveryError('The account could not be updated.')
    }
    await revokeAll(client, account.id)
    await invalidateResets(client, account.id)
    await audit(client, { action: 'auth.reset-password', entityId: account.id,
      requestId: randomUUID(), reason: 'DEV_DATABASE_OWNER' })
  })
}
