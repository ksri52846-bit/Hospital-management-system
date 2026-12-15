import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const text = z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u)
const version = z.int().positive().max(2147483647)
const duty = z.enum(['on_shift', 'off_duty'])
const ward = z.strictObject({ name: text, type: text, active: z.boolean().default(true) })
const nurse = z.strictObject({ userId: uuid, registrationNo: text, dutyStatus: duty })
const nurseUpdate = nurse.omit({ userId: true }).partial().extend({ version }).refine(input => Object.keys(input).length > 1)
const wardUpdate = z.strictObject({ name: text.optional(), type: text.optional(), active: z.boolean().optional(), version })
  .refine(input => Object.keys(input).length > 1)
const index = maximum => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(maximum))
const filters = statuses => z.strictObject({
  page: index(1000000).default(1), limit: index(100).default(20),
  search: z.string().trim().max(160).regex(/^[^\p{Cc}]*$/u).transform(value => value.toLowerCase()).default(''),
  status: z.enum(['all', ...statuses]).default('all'),
})
const instant = z.iso.datetime({ offset: true })
const shift = z.strictObject({ wardId: uuid, startsAt: instant, endsAt: instant })
  .refine(input => Date.parse(input.startsAt) < Date.parse(input.endsAt), { message: 'End must be after start.' })
const admit = z.strictObject({ patientId: uuid, bedId: uuid })
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('transfer'), admissionId: uuid, bedId: uuid, version }),
  z.strictObject({ action: z.literal('discharge'), admissionId: uuid, version }),
])
const bed = z.strictObject({ bedNo: text })
const dutyChange = z.strictObject({ action: z.literal('set_duty'), dutyStatus: duty, version })

export function wardNursingRoutes(service, auth) {
  const router = Router()
  const id = req => parse(uuid, req.params.id)
  const context = req => ({ identity: req.identity, authorization: req.get('Authorization'), requestId: req.requestId })
  function demand(req, permission) {
    req.auditAction = permission
    req.auditEntity = permission.split('.')[0]
    req.auditEntityId = uuid.safeParse(req.params.id).data
    if (!req.identity.permissions.includes(permission)) throw forbidden()
  }
  const guard = permission => async (req, _res, next) => {
    req.auditAction = permission ?? 'wards.actions'
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission) demand(req, permission)
    next()
  }
  for (const [resource, statuses, create, update] of [
    ['wards', ['active', 'inactive'], ward, wardUpdate],
    ['nurses', duty.options, nurse, nurseUpdate],
  ]) {
    const path = '/' + resource
    const query = filters(statuses)
    router.get(path, guard(resource + '.read'), async (req, res) =>
      res.json(await service.list(resource, parse(query, req.query), context(req))))
    router.get(path + '/:id', guard(resource + '.read'), async (req, res) =>
      send(res, await service.detail(resource, id(req), context(req))))
    router.post(path, guard(resource + '.create'), requireJson, async (req, res) =>
      send(res, await service.save(resource, null, parse(create, req.body), context(req)), 201))
    router.patch(path + '/:id', guard(resource + '.update'), requireJson, async (req, res) =>
      send(res, await service.save(resource, id(req), parse(update, req.body), context(req))))
  }
  router.post('/wards/:id/beds', guard('wards.beds'), requireJson, async (req, res) =>
    send(res, await service.addBed(id(req), parse(bed, req.body), context(req)), 201))
  router.post('/nurses/:id/shifts', guard('nurses.shifts'), requireJson, async (req, res) =>
    send(res, await service.shift(id(req), parse(shift, req.body), context(req)), 201))
  router.post('/nurses/:id/actions', guard('nurses.update'), requireJson, async (req, res) => {
    const { dutyStatus, version } = parse(dutyChange, req.body)
    send(res, await service.save('nurses', id(req), { dutyStatus, version }, context(req)))
  })
  router.post('/admissions', guard('admissions.admit'), requireJson, async (req, res) =>
    send(res, await service.allocate({ action: 'admit', ...parse(admit, req.body) }, null, context(req)), 201))
  router.post('/wards/:id/actions', guard(), requireJson, async (req, res) => {
    const input = parse(action, req.body)
    demand(req, 'admissions.' + input.action)
    send(res, await service.allocate(input, id(req), context(req)))
  })
  return router
}
