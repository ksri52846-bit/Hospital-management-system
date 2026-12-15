import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { invalid, unauthenticated } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

export const password = z.string().min(1)
  .refine(value => Buffer.byteLength(value) <= 72 && !value.includes('\0'), 'Use at most 72 UTF-8 bytes without null characters.')
export const secretToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const randomToken = () => randomBytes(32).toString('base64url')
export const hash = value => createHash('sha256').update(value).digest('hex')

export function hashPassword(value, settings) {
  if ([...value].length < settings.PASSWORD_MIN_LENGTH) throw invalid('Use at least ' + settings.PASSWORD_MIN_LENGTH + ' characters.')
  return bcrypt.hash(value, settings.BCRYPT_COST)
}

export function credentials(settings) {
  const key = settings.JWT_SECRET
  const issuer = settings.JWT_ISSUER
  const audience = settings.JWT_AUDIENCE
  const cookieKey = createHmac('sha256', key).update('careplus-refresh-v1').digest()
  const sign = body => createHmac('sha256', cookieKey).update(body).digest('base64url')
  return {
    refresh(id, remember) {
      const body = [id, remember ? '1' : '0', randomToken()].join('.')
      return body + '.' + sign(body)
    },
    decodeRefresh(cookie) {
      if (typeof cookie !== 'string' || cookie.length !== 126) return null
      const [id, mode, nonce, signature] = cookie.split('.')
      if (!uuid.safeParse(id).success || !['0', '1'].includes(mode) ||
          !secretToken.safeParse(nonce).success || !secretToken.safeParse(signature).success) return null
      const expected = sign([id, mode, nonce].join('.'))
      if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
      return { id, remember: mode === '1' }
    },
    access(userId, sid) {
      return jwt.sign({ sid }, key, { algorithm: 'HS256', issuer, audience, subject: userId, expiresIn: settings.ACCESS_TOKEN_SECONDS })
    },
    decodeAccess(token) {
      try {
        const claims = jwt.verify(token, key, { algorithms: ['HS256'], issuer, audience, maxAge: settings.ACCESS_TOKEN_SECONDS })
        if (!uuid.safeParse(claims.sub).success || !uuid.safeParse(claims.sid).success || !Number.isInteger(claims.exp)) throw unauthenticated()
        return claims
      } catch {
        throw unauthenticated()
      }
    },
  }
}
