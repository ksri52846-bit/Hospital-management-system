import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { hash, password, secretToken } from './credentials.js'
import { email } from '../../utils/validation.js'
import { forbidden, HttpError, parse, requireJson, send } from '../../middleware/http.js'

const name = '__Secure-careplus-refresh'
const options = { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/v1/auth' }
const login = z.strictObject({ email, password, remember: z.boolean().default(false) })
const reset = z.strictObject({ token: secretToken, newPassword: password })
const forgot = z.strictObject({ email })
const actions = new Map([
  ['/login', 'auth.login'], ['/refresh', 'auth.refresh'], ['/logout', 'auth.logout'],
  // Retain the audit action for denied requests to the retired endpoint.
  ['/register', 'auth.register'],
  ['/forgot-password', 'auth.forgot-password'], ['/reset-password', 'auth.reset-password'],
])

function readCookie(req) {
  return req.headers.cookie?.split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='))?.slice(name.length + 1)
}
function limit(max, byEmail = false) {
  return rateLimit({
    limit: max, windowMs: 900000, standardHeaders: 'draft-8', legacyHeaders: false,
    ...(byEmail ? { keyGenerator: req => hash(req.input.email) } : {}),
    handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMITED', 'Too many requests. Try again later.')),
  })
}
const input = schema => (req, _res, next) => {
  req.input = parse(schema, req.body)
  next()
}
function sessionResponse(res, { data, cookie, remember, expiresAt }) {
  res.cookie(name, cookie, { ...options, ...(remember ? { expires: expiresAt } : {}) })
  send(res, data)
}

export function authRoutes(auth, origin) {
  const router = Router()
  router.use((req, _res, next) => {
    req.auditAction = actions.get(req.path)
    if (req.get('Origin') !== origin || req.get('X-CarePlus-Request') !== '1') throw forbidden()
    next()
  })
  router.post('/login', limit(60), requireJson, input(login), limit(10, true), async (req, res) =>
    sessionResponse(res, await auth.login(req.input, req.requestId)))
  router.post('/refresh', limit(120), async (req, res) =>
    sessionResponse(res, await auth.refresh(readCookie(req), req.requestId)))
  router.post('/logout', limit(120), async (req, res) => {
    await auth.logout(readCookie(req), req.requestId)
    res.clearCookie(name, options).status(204).end()
  })
  router.post('/forgot-password', limit(30), requireJson, input(forgot), limit(5, true), async (req, res) => {
    await auth.forgot(req.input.email, req.requestId)
    send(res, { message: 'Request accepted. If eligible, check your inbox for a password link. If it does not arrive, contact your administrator.' }, 202)
  })
  router.post('/reset-password', limit(30), requireJson, input(reset), async (req, res) => {
    await auth.reset(req.input, req.requestId)
    res.status(204).end()
  })
  return router
}
