export function audit(client, { actorId = null, action, entity = 'user', entityId = null, requestId, outcome = 'allowed', reason = null }) {
  return client.query(
    'INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, request_id, outcome, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [actorId, action, entity, entityId, requestId, outcome, reason],
  )
}
export function auditDenials(pool) {
  return async (error, req, _res, next) => {
    // Record rejected billing writes after the business transaction rolls back.
    const rejectedBill = req.auditEntity === 'bill' && req.method !== 'GET'
      && [409, 422].includes(error.status)
    if (!error.auditRecorded && req.auditAction && (rejectedBill || [401, 403, 404, 429].includes(error.status))) {
      await audit(pool, {
        actorId: req.identity?.id, action: req.auditAction, entity: req.auditEntity, entityId: req.auditEntityId,
        requestId: req.requestId, outcome: 'denied', reason: error.code,
      })
    }
    next(error)
  }
}
