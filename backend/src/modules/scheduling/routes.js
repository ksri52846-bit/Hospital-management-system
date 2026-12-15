import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const version = z.int().min(1).max(2147483647)
const label = z.string().trim().min(1).max(160)
const calendarDate = z.iso.date().refine(value => !value.startsWith('0000') && value <= new Date().toISOString().slice(0, 10), 'Enter a valid birth date that is not in the future.')
const dateTime = z.iso.datetime({ offset: true })
const demographics = { fullName: label, birthDate: calendarDate.nullable().optional(), gender: label.nullable().optional() }
const availability = z.enum(['available', 'on_leave', 'inactive'])
const reason = z.enum(['patient_request', 'scheduling_conflict', 'registration_error', 'other'])
const schemas = {
  patients: {
    status: ['all', 'active', 'archived'],
    create: z.strictObject({ ...demographics, phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/).optional() }),
    update: z.strictObject({ ...demographics, fullName: label.optional(), version }).refine(input => Object.keys(input).length > 1, 'Provide a demographic change.'),
    actions: z.strictObject({ action: z.literal('archive'), version, reason }),
  },
  doctors: {
    status: ['all', ...availability.options],
    create: z.strictObject({ userId: uuid, registrationNo: label.transform(value => value.toUpperCase()), specialty: label }),
    update: z.strictObject({ specialty: label.optional(), availability: z.enum(['available', 'on_leave']).optional(), version }).refine(input => Object.keys(input).length > 1, 'Provide a profile change.'),
    actions: z.strictObject({ action: z.literal('deactivate'), version, reason }),
  },
  appointments: {
    status: ['all', 'booked', 'checked_in', 'completed', 'cancelled'],
    create: z.strictObject({ patientId: uuid, slotId: uuid }),
    update: z.strictObject({ version }),
    actions: z.discriminatedUnion('action', [
      z.strictObject({ action: z.literal('reschedule'), version, slotId: uuid }),
      z.strictObject({ action: z.literal('cancel'), version, reason }),
      z.strictObject({ action: z.literal('check_in'), version }),
      z.strictObject({ action: z.literal('complete'), version }),
    ]),
  },
}
const integer = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const filters = status => z.strictObject({
  page: integer(1000000).default(1),
  limit: integer(100).default(20),
  search: z.string().trim().toLowerCase().max(160).default(''),
  status: z.enum(status).default('all'),
  sort: z.enum(['createdAt', 'status']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
})
const publication = z.strictObject({ startsAt: dateTime, endsAt: dateTime })

export function schedulingRoutes(service, auth) {
  const router = Router()
  const guard = (resource, action, permission = action) => async (req, _res, next) => {
    req.auditAction = resource + '.' + action
    req.auditEntity = { patients: 'patient', doctors: 'doctor', appointments: 'appointment' }[resource]
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission && !req.identity.permissions.includes(resource + '.' + permission)) throw forbidden()
    next()
  }
  const context = req => ({
    identity: req.identity, actorId: req.identity.id, authorization: req.get('Authorization'), requestId: req.requestId,
  })
  const id = req => parse(uuid, req.params.id)
  for (const [resource, schema] of Object.entries(schemas)) {
    const path = '/' + resource
    const query = filters(schema.status)
    router.get(path, guard(resource, 'read'), async (req, res) =>
      res.json(await service.list(resource, parse(query, req.query), context(req))))
    router.get(path + '/:id', guard(resource, 'read'), async (req, res) =>
      send(res, await service.detail(resource, id(req), context(req))))
    router.post(path, guard(resource, 'create'), requireJson, async (req, res) =>
      send(res, await service.create(resource, parse(schema.create, req.body), context(req)), 201))
    router.patch(path + '/:id', guard(resource, 'update'), requireJson, async (req, res) =>
      send(res, await service.update(resource, id(req), parse(schema.update, req.body), context(req))))
    router.post(path + '/:id/actions', guard(resource, 'actions', null), requireJson, async (req, res) => {
      const input = parse(schema.actions, req.body)
      req.auditAction = resource + '.' + input.action
      send(res, await service.action(resource, id(req), input, context(req)))
    })
  }
  router.get('/doctors/:id/slots', guard('doctors', 'slots.read', 'read'), async (req, res) =>
    send(res, await service.slots(id(req), context(req))))
  router.post('/doctors/:id/slots', guard('doctors', 'slots.publish'), requireJson, async (req, res) =>
    send(res, await service.publish(id(req), parse(publication, req.body), context(req)), 201))
  return router
}
