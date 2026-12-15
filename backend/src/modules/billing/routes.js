import { Router } from 'express'
import { z } from 'zod'
import { parse, requireJson, send } from '../../middleware/http.js'
import { uuid } from '../../utils/validation.js'

const version = z.int().positive().max(2147483647)
const money = z.string().regex(/^(0|[1-9][0-9]{0,9})[.][0-9]{2}$/, 'Enter an amount with two decimal places.')
  .refine(value => value !== '0.00', 'Enter a positive amount.')
const item = z.strictObject({ version, description: z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u),
  quantity: z.int().positive().max(999999), unitPrice: money })
export const payment = z.strictObject({ amount: money, method: z.enum(['cash', 'demo']), idempotencyKey: uuid.transform(s => s.toLowerCase()) })
const action = z.strictObject({ version, action: z.enum(['issue', 'reconcile', 'refund', 'void']) })
const positive = max => z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.int().max(max))
const filters = z.strictObject({
  page: positive(1000000).default(1), limit: positive(100).default(20),
  search: z.string().trim().max(160).regex(/^[^\p{Cc}]*$/u).default(''),
  status: z.enum(['all', 'draft', 'issued', 'paid', 'reconciled']).default('all'),
  sort: z.enum(['createdAt', 'billNo', 'total', 'balance']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
})

export function billingRoutes(execute, auth) {
  const router = Router()
  function handle(operation, schema, status = 200) {
    return async (req, res) => {
      req.auditAction = 'bills.' + operation
      req.auditEntity = 'bill'
      req.identity = await auth.authenticate(req.get('Authorization'))
      const id = req.params.id ? parse(uuid, req.params.id) : null
      req.auditEntityId = id
      const input = parse(schema, operation === 'read' ? req.query : req.body)
      const name = input.action ?? operation
      req.auditAction = 'bills.' + name
      const result = await execute({ actorId: req.identity.id, requestId: req.requestId,
        authorization: req.get('Authorization') }, name, id, input)
      if (!id && name === 'read') return res.json(result)
      send(res, result, status)
    }
  }
  router.get('/bills', handle('read', filters))
  router.get('/bills/:id', handle('read', z.strictObject({})))
  router.post('/bills', requireJson, handle('create', z.strictObject({ patientId: uuid }), 201))
  router.patch('/bills/:id', requireJson, handle('update', item.extend({ itemId: uuid })))
  router.post('/bills/:id/items', requireJson, handle('update', item, 201))
  router.post('/bills/:id/actions', requireJson, handle('actions', action))
  router.post('/bills/:id/payments', requireJson, handle('pay', payment, 201))
  return router
}
