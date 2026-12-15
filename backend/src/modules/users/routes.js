import { Router } from 'express'
import { z } from 'zod'
import { email, uuid } from '../../utils/validation.js'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { password } from '../authentication/credentials.js'

const integer = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const filters = z.strictObject({
  page: integer(1000000).default(1), limit: integer(100).default(20),
  search: z.string().trim().toLowerCase().max(254).default(''),
  status: z.enum(['all', 'active', 'inactive']).default('all'),
  sort: z.enum(['email', 'createdAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
})
const version = z.int().min(1).max(2147483647)
const create = z.strictObject({ email })
const update = z.strictObject({ email, version })
const lifecycle = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('activate'), version, newPassword: password.optional() }),
  z.strictObject({ action: z.literal('deactivate'), version, reason: z.enum(['employment_ended', 'access_suspended', 'account_created_in_error']) }),
])
const assignment = z.strictObject({ version, roleIds: z.array(uuid).max(9).refine(ids => new Set(ids).size === ids.length, 'Role IDs must be unique.') })

export function userRoutes(service, auth) {
  const router = Router()
  const guard = (action, permission = action) => async (req, _res, next) => {
    req.auditAction = action
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission && !req.identity.permissions.includes(permission)) throw forbidden()
    next()
  }
  const context = req => ({ actorId: req.identity.id, authorization: req.get('Authorization'), requestId: req.requestId })
  const id = req => parse(uuid, req.params.id)
  router.get('/roles', guard('roles.read'), async (req, res) => send(res, await service.roles(context(req))))
  router.get('/users', guard('users.read'), async (req, res) => res.json(await service.list(parse(filters, req.query), context(req))))
  router.get('/users/:id', guard('users.read'), async (req, res) => send(res, await service.detail(id(req), context(req))))
  router.post('/users', guard('users.create'), requireJson, async (req, res) =>
    send(res, await service.create(parse(create, req.body).email, context(req)), 201))
  router.patch('/users/:id', guard('users.update'), requireJson, async (req, res) =>
    send(res, await service.update(id(req), parse(update, req.body), context(req))))
  router.post('/users/:id/actions', guard('users.lifecycle', null), requireJson, async (req, res) =>
    send(res, await service.action(id(req), parse(lifecycle, req.body), context(req))))
  router.put('/users/:id/roles', guard('roles.assign'), requireJson, async (req, res) =>
    send(res, await service.assign(id(req), parse(assignment, req.body), context(req))))
  return router
}
