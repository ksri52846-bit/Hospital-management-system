import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const version = z.int().positive().max(2147483647)
const acuity = z.int().min(1).max(5)
const notes = z.string().trim().max(2000).regex(/^(?:[^\p{Cc}]|[\r\n\t])*$/u).nullable()
const reason = z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u)
const actions = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('set_doctor'), doctorId: uuid, version }),
  z.strictObject({ action: z.enum(['add_nurse', 'remove_nurse']), nurseId: uuid, version }),
  z.strictObject({ action: z.literal('triage'), acuity, notes: notes.optional(), version }),
  z.strictObject({ action: z.enum(['request_admission', 'close']), reason, version }),
  z.strictObject({ action: z.literal('transfer'), bedId: uuid, version }),
])
const edit = z.strictObject({ version, acuity: acuity.optional(), notes: notes.optional() })
  .refine(input => Object.keys(input).length > 1, 'Provide an acuity or notes update.')
const number = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const filters = z.strictObject({
  page: number(1000000).default(1), limit: number(100).default(20),
  search: z.string().trim().max(160).regex(/^[^\p{Cc}]*$/u).transform(value => value.toLowerCase()).default(''),
  status: z.enum(['all', 'registered', 'triaged', 'admission_requested', 'transferred', 'closed']).default('all'),
})
const permissions = { set_doctor: 'assign', add_nurse: 'assign', remove_nurse: 'assign' }

export function emergencyRoutes(service, auth) {
  const router = Router()
  const resource = '/emergency-cases'
  const target = resource + '/:id'
  const id = req => parse(uuid, req.params.id)
  const context = req => ({ actorId: req.identity.id, authorization: req.get('Authorization'), requestId: req.requestId })
  function demand(req, action) {
    req.auditAction = 'emergency-cases.' + action
    if (!req.identity.permissions.includes(req.auditAction)) throw forbidden()
  }
  const guard = action => async (req, _res, next) => {
    req.auditAction = 'emergency-cases.' + (action ?? 'actions')
    req.auditEntity = 'emergency-cases'
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (action) demand(req, action)
    next()
  }

  router.get(resource, guard('read'), async (req, res) => res.json(await service.list(parse(filters, req.query), context(req))))
  router.get(target, guard('read'), async (req, res) => send(res, await service.detail(id(req), context(req))))
  router.post(resource, guard('create'), requireJson, async (req, res) =>
    send(res, await service.register(parse(z.strictObject({ patientId: uuid.optional() }), req.body), context(req)), 201))
  router.patch(target, guard('update'), requireJson, async (req, res) =>
    send(res, await service.change(id(req), 'update', { ...parse(edit, req.body), action: 'update' }, context(req))))
  router.post(target + '/actions', guard(), requireJson, async (req, res) => {
    const input = parse(actions, req.body)
    const permission = permissions[input.action] ?? input.action
    demand(req, permission)
    send(res, await service.change(id(req), permission, input, context(req)))
  })
  return router
}
