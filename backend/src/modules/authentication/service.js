import { canSignIn } from './admin.js'
import { randomUUID } from 'node:crypto'
import bcrypt from 'bcrypt'
import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { HttpError, unauthenticated } from '../../middleware/http.js'
import { credentials, hash, hashPassword, randomToken } from './credentials.js'
import * as sessions from './repository.js'

const live = row => row && !row.revoked_at && row.expires_at.getTime() > Date.now()
const resetError = () => new HttpError(422, 'INVALID_RESET', 'This reset link is invalid or has expired.')
const invalidLogin = () => new HttpError(401, 'UNAUTHENTICATED', 'Unable to sign in. Check your email and password, or contact your CarePlus administrator about account activation.')

export async function createAuth({ pool, settings, identities, deliver }) {
  const tokens = credentials(settings)
  const dummyHash = await bcrypt.hash(randomToken(), settings.BCRYPT_COST)
  const sessionAudit = (client, actorId, action, entityId, requestId, outcome, reason) =>
    audit(client, { actorId, action, entity: 'session', entityId, requestId, outcome, reason })
  const result = (user, id, cookie, remember, expiresAt) =>
    ({ data: { accessToken: tokens.access(user.id, id), user, remembered: remember }, cookie, remember, expiresAt })

  async function revokeUserAccess(client, id) {
    await sessions.revokeAll(client, id)
    await sessions.invalidateResets(client, id)
  }

  function requireDelivery() {
    if (!deliver) throw new HttpError(503, 'RESET_DELIVERY_UNAVAILABLE', 'Password email delivery is unavailable. Contact your administrator.')
  }

  async function prepareLink(client, user, requestId) {
    requireDelivery()
    const token = randomToken()
    const digest = hash(token)
    await sessions.invalidateResets(client, user.id)
    await sessions.insertReset(client, user.id, digest)
    const event = { actorId: null, action: 'auth.forgot-password', entityId: user.id, requestId }
    await audit(client, event)
    return { digest, event, message: { email: user.email, invitation: false,
      link: new URL('/reset-password#token=' + token, settings.CORS_ORIGIN).href } }
  }

  async function sendLink({ digest, event, message }) {
    try {
      await deliver(message)
    } catch {
      await transaction(pool, async client => {
        await sessions.cancelReset(client, digest)
        await audit(client, { ...event, outcome: 'denied', reason: 'DELIVERY_FAILED' })
      })
      return false
    }
    return true
  }

  return {
    revokeUserAccess,
    async forgot(email, requestId) {
      requireDelivery()
      const initial = await identities.findPassword(pool, email)
      if (!initial) return
      const link = await transaction(pool, async client => {
        const user = await identities.lockUser(client, initial.id)
        if (!user?.active || user.email !== email || !canSignIn(await identities.getIdentity(client, user.id))) return null
        return prepareLink(client, user, requestId)
      })
      // Keep provider latency and recipient-specific failures out of the public response.
      if (link) void sendLink(link).catch(() => console.error(JSON.stringify({ event: 'password_delivery_cleanup_failed', requestId })))
    },
    async authenticate(authorization, client = pool) {
      const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1]
      if (!token) throw unauthenticated()
      const claims = tokens.decodeAccess(token)
      const identity = await identities.getIdentity(client, claims.sub)
      if (!canSignIn(identity)) throw unauthenticated()
      // Grants change in the same transaction as revocation. Read the session last
      // so a token cannot acquire permissions committed after its prior session check.
      const session = await sessions.session(client, claims.sid)
      if (!live(session) || session.user_id !== claims.sub) throw unauthenticated()
      return identity
    },
    async login({ email, password, remember: requestedRemember }, requestId) {
      const remember = requestedRemember === true && Boolean(settings.REMEMBER_SESSION_SECONDS)
      const initial = await identities.findPassword(pool, email)
      if (!await bcrypt.compare(password, initial?.password_hash ?? dummyHash) || !initial?.password_hash) throw invalidLogin()
      return transaction(pool, async client => {
        const user = await identities.lockUser(client, initial.id)
        if (!user?.active || user.password_hash !== initial.password_hash || user.email !== email) throw invalidLogin()
        const identity = await identities.getIdentity(client, user.id)
        if (!canSignIn(identity)) throw invalidLogin()
        const id = randomUUID()
        const cookie = tokens.refresh(id, remember)
        const expiresAt = new Date(Date.now() + 1000 * (remember ? settings.REMEMBER_SESSION_SECONDS : settings.SESSION_SECONDS))
        await sessions.insertSession(client, { id, userId: user.id, hash: hash(cookie), expiresAt })
        await sessionAudit(client, user.id, 'auth.login', id, requestId)
        return result(identity, id, cookie, remember, expiresAt)
      })
    },
    async refresh(cookie, requestId) {
      const info = tokens.decodeRefresh(cookie)
      if (!info) throw unauthenticated()
      const initial = await sessions.session(pool, info.id)
      if (!live(initial)) throw unauthenticated()
      const successor = await transaction(pool, async client => {
        const user = await identities.lockUser(client, initial.user_id)
        const session = await sessions.session(client, info.id, true)
        if (!user?.active || !live(session)) return null
        if (session.token_hash !== hash(cookie)) {
          await sessions.revoke(client, info.id)
          await sessionAudit(client, user.id, 'auth.refresh', info.id, requestId, 'denied', 'REFRESH_REUSE')
          return { replay: true }
        }
        const identity = await identities.getIdentity(client, user.id)
        if (!canSignIn(identity)) return null
        const next = tokens.refresh(info.id, info.remember)
        await sessions.rotate(client, info.id, hash(next))
        await sessionAudit(client, user.id, 'auth.refresh', info.id, requestId)
        return result(identity, info.id, next, info.remember, session.expires_at)
      })
      if (!successor || successor.replay) {
        const error = unauthenticated()
        error.auditRecorded = Boolean(successor?.replay)
        throw error
      }
      return successor
    },
    async logout(cookie, requestId) {
      const info = tokens.decodeRefresh(cookie)
      if (!info) return
      await transaction(pool, async client => {
        const session = await sessions.session(client, info.id, true)
        if (!live(session)) return
        await sessions.revoke(client, info.id)
        await sessionAudit(client, session.user_id, 'auth.logout', info.id, requestId)
      })
    },
    async reset({ token, newPassword }, requestId) {
      const initial = await sessions.resetByHash(pool, hash(token))
      if (!initial) throw resetError()
      const passwordHash = await hashPassword(newPassword, settings)
      await transaction(pool, async client => {
        const user = await identities.lockUser(client, initial.user_id)
        if (!user?.active || !canSignIn(await identities.getIdentity(client, user.id)) ||
            !(await sessions.consumeReset(client, initial.id)).rowCount) throw resetError()
        await identities.updateUser(client, user.id, { passwordHash })
        await revokeUserAccess(client, user.id)
        await audit(client, { actorId: user.id, action: 'auth.reset-password', entityId: user.id, requestId })
      })
    },
  }
}
