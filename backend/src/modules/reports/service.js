import { audit } from '../../middleware/audit.js'
import { isDeepStrictEqual } from 'node:util'
import { forbidden, HttpError } from '../../middleware/http.js'
import { csv, maxRows } from './export.js'
import { createReader } from './repository.js'

export const timeZone = 'Asia/Kolkata'

export function reportScope(actor, operation) {
  const role = name => actor.roles.includes(name)
  const can = permission => actor.permissions.includes(permission)
  const hospital = role('Hospital Administrator')
  const counts = hospital || role('Super Admin')
  const doctor = role('Doctor') && can('appointments.read') && !!actor.id
  const cashier = role('Billing Staff') && can('bills.read') && !!actor.id
  if (!can('reports.read') || !(counts || doctor || cashier)) throw forbidden()
  if (operation === 'export' && !(hospital && can('reports.export'))) throw forbidden()
  return {
    patients: counts, appointments: counts || doctor, doctor: counts ? null : actor.id,
    revenue: hospital || cashier, cashier: hospital ? null : actor.id, departments: hospital,
  }
}

export function createReports({ pool, reportPool, auth }) {
  const read = createReader(reportPool)
  return async function generate(context, operation, filters) {
    const scope = reportScope(context.actor, operation)
    if (!reportPool) throw new HttpError(503, 'REPORTS_UNAVAILABLE', 'Reporting is unavailable.')
    const report = await read(scope, filters, timeZone)
    if (report.departments?.length > maxRows) {
      throw new HttpError(413, 'REPORT_TOO_LARGE', 'Too many specialties. Select a shorter period.')
    }
    const { series, ...summary } = report
    const result = operation === 'export' ? csv(report) :
      operation === 'trends' ? { ...summary, series, timeZone } : { ...summary, timeZone }
    // Recheck active session and scope after the read, before releasing any bytes.
    const current = await auth.authenticate(context.authorization)
    if (current.id !== context.actor.id || !isDeepStrictEqual(reportScope(current, operation), scope)) throw forbidden()
    await audit(pool, { actorId: current.id, requestId: context.requestId,
      entity: 'report', action: 'reports.' + operation })
    return result
  }
}
