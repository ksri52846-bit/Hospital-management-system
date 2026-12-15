import { Router } from 'express'
import { z } from 'zod'
import { forbidden, parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const version = z.int().positive().max(2147483647)
const quantity = z.int().positive().max(1000000)
const label = z.string().trim().min(1).max(160).refine(value => !value.includes('\u0000'), 'Enter plain text.')
const item = z.strictObject({ medicineId: uuid, dose: label, frequency: label, duration: label, quantity })
const items = z.array(item).max(30)
const medicine = z.strictObject({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_.-]{0,39}$/),
  name: label, category: label, reorderLevel: z.int().min(0).max(1000000),
  unitPrice: z.string().regex(/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/),
})
const batch = z.strictObject({
  batchNo: label, expiryDate: z.iso.date().refine(value => !value.startsWith('0000')), quantity,
})
const receipt = batch.extend({ action: z.literal('receive'), version })
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('sign'), version }),
  z.strictObject({ action: z.literal('cancel'), version, reason: label }),
  z.strictObject({ action: z.literal('dispense'), version }),
])
const integer = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const query = statuses => z.strictObject({
  page: integer(1000000).default(1), limit: integer(100).default(20),
  search: z.string().trim().toLowerCase().max(160).refine(value => !value.includes('\u0000')).default(''),
  status: z.enum(['all', ...statuses]).default('all'),
})

export function pharmacyRoutes(service, auth) {
  const router = Router()
  const guard = (resource, permission) => async (req, _res, next) => {
    req.auditAction = resource + '.' + (permission ?? 'actions')
    req.auditEntity = resource === 'prescriptions' ? 'prescription' : 'medicine'
    req.auditEntityId = uuid.safeParse(req.params.id).data
    req.identity = await auth.authenticate(req.get('Authorization'))
    if (permission && !req.identity.permissions.includes(resource + '.' + permission)) throw forbidden()
    next()
  }
  const context = req => ({ identity: req.identity, authorization: req.get('Authorization'), requestId: req.requestId })
  const id = req => parse(uuid, req.params.id)
  const requireAction = (req, resource, operation) => {
    req.auditAction = resource + '.' + operation
    if (!req.identity.permissions.includes(req.auditAction)) throw forbidden()
  }
  for (const [resource, statuses, create, update] of [
    ['prescriptions', ['draft', 'signed', 'cancelled', 'dispensed'],
      z.strictObject({ recordId: uuid, doctorId: uuid, items: items.default([]) }),
      z.strictObject({ version, items })],
    ['medicines', ['in_stock', 'low_stock', 'out_of_stock'], medicine,
      medicine.partial().extend({ version }).refine(input => Object.keys(input).length > 1, 'Enter a catalog change.')],
  ]) {
    const path = '/' + resource
    const filters = query(statuses)
    router.get(path, guard(resource, 'read'), async (req, res) =>
      res.json(await service.list(resource, parse(filters, req.query), context(req))))
    router.get(path + '/:id', guard(resource, 'read'), async (req, res) =>
      send(res, await service.detail(resource, id(req), context(req))))
    router.post(path, guard(resource, 'create'), requireJson, async (req, res) =>
      send(res, await service.create(resource, parse(create, req.body), context(req)), 201))
    router.patch(path + '/:id', guard(resource, 'update'), requireJson, async (req, res) =>
      send(res, await service.update(resource, id(req), parse(update, req.body), context(req))))
  }
  router.post('/prescriptions/:id/items', guard('prescriptions', 'update'), requireJson, async (req, res) =>
    send(res, await service.addItem(id(req), parse(item.extend({ version }), req.body), context(req)), 201))
  router.post('/prescriptions/:id/actions', guard('prescriptions'), requireJson, async (req, res) => {
    const input = parse(action, req.body)
    requireAction(req, 'prescriptions', input.action)
    if (input.action === 'dispense') input.key = parse(uuid, req.get('Idempotency-Key'))
    send(res, await service.action(id(req), input, context(req)))
  })
  router.post('/medicines/:id/batches', guard('medicines', 'receive'), requireJson, async (req, res) =>
    send(res, await service.receive(id(req), parse(batch, req.body), context(req)), 201))
  router.post('/medicines/:id/actions', guard('medicines', 'receive'), requireJson, async (req, res) =>
    send(res, await service.receive(id(req), parse(receipt, req.body), context(req))))
  return router
}
