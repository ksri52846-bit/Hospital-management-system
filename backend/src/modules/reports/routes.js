import { Router } from 'express'
import { audit } from '../../middleware/audit.js'
import { parse, send } from '../../middleware/http.js'
import { queries } from './validation.js'
import { createReports } from './service.js'

export function reportRoutes(dependencies) {
  const router = Router()
  const generate = createReports(dependencies)
  for (const [operation, schema] of Object.entries(queries)) {
    router.get('/reports/' + operation, async (req, res) => {
      req.auditAction = 'reports.' + operation
      req.auditEntity = 'report'
      const authorization = req.get('Authorization')
      req.identity = await dependencies.auth.authenticate(authorization)
      try {
        const filters = parse(schema, req.query)
        const result = await generate({ actor: req.identity, authorization, requestId: req.requestId }, operation, filters)
        if (operation === 'export') {
          return res.attachment('careplus-' + filters.from + '-' + filters.to + '.csv')
            .type('text/csv').send(result)
        }
        send(res, result)
      } catch (error) {
        // Authentication and access denials use the shared audit middleware.
        if (![401, 403, 404, 429].includes(error.status)) {
          await audit(dependencies.pool, { actorId: req.identity.id, action: req.auditAction,
            entity: 'report', requestId: req.requestId, outcome: 'denied',
            reason: [413, 422, 503].includes(error.status) ? error.code : 'REPORT_FAILED' })
        }
        throw error
      }
    })
  }
  return router
}
