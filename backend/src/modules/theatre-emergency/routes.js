import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const label = z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u)
const version = z.int().positive().max(2147483647)
const instant = z.iso.datetime({ offset: true })
const fields = { theatreId: uuid, doctorId: uuid, procedureName: label, startsAt: instant, endsAt: instant }
const createSurgery = z.strictObject({ ...fields, patientId: uuid })
const editSurgery = z.strictObject(fields).partial().extend({ version })
  .refine(input => Object.keys(input).length > 1, 'Provide a schedule field to update.')
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['confirm', 'start', 'complete']), version }),
  z.strictObject({ action: z.literal('cancel'), version, reason: label }),
])
const pageNumber = maximum => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(maximum))
const query = statuses => z.strictObject({
  page: pageNumber(1000000).default(1), limit: pageNumber(100).default(20),
  search: z.string().trim().max(160).regex(/^[^\p{Cc}]*$/u).transform(value => value.toLowerCase()).default(''),
  status: z.enum(['all', ...statuses]).default('all'),
})

export function theatreEmergencyRoutes(service, auth) {
  const router = Router()
  const id = req => parse(uuid, req.params.id)
  const context = req => ({ actorId: req.identity.id, authorization: req.get('Authorization'), requestId: req.requestId })
  const guard = permission => async (req, _res, next) => {
    req.auditAction = permission
    req.auditEntity = permission.split('.')[0]
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission !== 'surgeries.actions' && !req.identity.permissions.includes(permission)) throw forbidden()
    next()
  }

  const filters = query(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled'])
  router.get('/surgeries', guard('surgeries.read'), async (req, res) =>
    res.json(await service.list(parse(filters, req.query), context(req))))
  router.get('/surgeries/:id', guard('surgeries.read'), async (req, res) =>
    send(res, await service.detail(id(req), context(req))))
  router.get('/theatres', guard('surgeries.read'), async (req, res) => send(res, await service.theatres(context(req))))
  router.post('/surgeries', guard('surgeries.create'), requireJson, async (req, res) =>
    send(res, await service.save(null, parse(createSurgery, req.body), context(req)), 201))
  router.patch('/surgeries/:id', guard('surgeries.update'), requireJson, async (req, res) =>
    send(res, await service.save(id(req), parse(editSurgery, req.body), context(req))))
  router.post('/surgeries/:id/staff', guard('surgeries.staff'), requireJson, async (req, res) =>
    send(res, await service.assign(id(req), parse(z.strictObject({ userId: uuid }), req.body), context(req)), 201))
  router.post('/surgeries/:id/actions', guard('surgeries.actions'), requireJson, async (req, res) => {
    const input = parse(action, req.body)
    req.auditAction = 'surgeries.' + input.action
    send(res, await service.action(id(req), input, context(req)))
  })
  return router
}
