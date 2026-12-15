import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const version = z.int().min(1).max(2147483647)
const notes = z.string().trim().max(4000).refine(value => !value.includes('\u0000'), 'Enter plain text.')
const care = { patientId: uuid, doctorId: uuid }
const recordCreate = z.strictObject({ ...care, appointmentId: uuid.optional(), notes: notes.default('') })
const orderCreate = z.strictObject({ ...care, testId: uuid, medicalRecordId: uuid.optional(), appointmentId: uuid.optional() })
  .refine(input => !(input.medicalRecordId && input.appointmentId), 'Select an encounter or an appointment.')
const patch = z.strictObject({ version, notes })
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('sign'), version }),
  z.strictObject({ action: z.literal('release'), version }),
  z.strictObject({ action: z.literal('amend'), version, reason: notes.pipe(z.string().min(1).max(240)) }),
])
const integer = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const filters = statuses => z.strictObject({
  page: integer(1000000).default(1),
  limit: integer(100).default(20),
  search: z.string().trim().toLowerCase().regex(/^[a-f0-9-]{0,36}$/).default(''),
  status: z.enum(['all', ...statuses]).default('all'),
})

export function clinicalRoutes(service, auth) {
  const router = Router()
  const guard = (resource, operation, permission = operation) => async (req, _res, next) => {
    req.auditAction = resource + '.' + operation
    req.auditEntity = resource === 'records' ? 'medical_record' : resource
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission && !req.identity.permissions.includes(resource + '.' + permission)) throw forbidden()
    next()
  }
  const context = req => ({ identity: req.identity, authorization: req.get('Authorization'), requestId: req.requestId })
  const id = req => parse(uuid, req.params.id)
  const deny = () => { throw forbidden() }

  for (const [resource, path, schema, statuses] of [
    ['records', '/medical-records', recordCreate, ['draft', 'signed', 'released']],
    ['lab-orders', '/lab-orders', orderCreate, ['requested', 'collected', 'processing', 'verified', 'released']],
  ]) {
    const query = filters(statuses)
    router.get(path, guard(resource, 'read'), async (req, res) =>
      res.json(await service.list(resource, parse(query, req.query), context(req))))
    router.get(path + '/:id', guard(resource, 'read'), async (req, res) =>
      send(res, await service.detail(resource, id(req), context(req))))
    router.post(path, guard(resource, 'create'), requireJson, async (req, res) =>
      send(res, await service.create(resource, parse(schema, req.body), context(req)), 201))
  }
  router.patch('/medical-records/:id', guard('records', 'update'), requireJson, async (req, res) =>
    send(res, await service.update(id(req), parse(patch, req.body), context(req))))
  router.post('/medical-records/:id/actions', guard('records', 'actions', null), requireJson, async (req, res) => {
    const input = parse(action, req.body)
    req.auditAction = 'records.' + input.action
    send(res, await service.action(id(req), input, context(req)))
  })
  router.get('/medical-records/:id/files', guard('records', 'files.read', 'read'), async (req, res) =>
    send(res, await service.files(id(req), context(req))))
  router.post('/medical-records/:id/files', guard('records', 'files.upload'), deny)
  router.get('/medical-records/:id/files/:fileId/download', guard('records', 'files.download', 'read'), deny)
  router.patch('/lab-orders/:id', guard('lab-orders', 'update'), deny)
  router.post('/lab-orders/:id/actions', guard('lab-orders', 'actions'), deny)
  router.get('/lab-tests', guard('lab-tests', 'read'), async (req, res) => send(res, await service.catalog(context(req))))
  router.post('/lab-tests', guard('lab-tests', 'create'), deny)
  return router
}
