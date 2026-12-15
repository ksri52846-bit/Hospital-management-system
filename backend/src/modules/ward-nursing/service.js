import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import { detail, first, list } from './repository.js'
import { isAdmin } from '../authentication/admin.js'

const requireRow = row => {
  if (!row) throw missing()
  return row
}
const requireVersion = (row, version) => {
  if (row.version !== version) throw conflict('This entry changed. Reload it and try again.')
}
const lockWard = async (client, id) => requireRow(await first(client, 'SELECT * FROM wards WHERE id=$1 FOR UPDATE', [id]))
const lockNurse = async (client, id) => requireRow(await first(client, 'SELECT * FROM nurses WHERE id=$1 FOR UPDATE', [id]))

async function activeNurse(client, id) {
  const user = await lockUser(client, id)
  const role = await first(client, `SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
    WHERE ur.user_id=$1 AND r.name='Nurse'`, [id])
  if (!user?.active || !role) throw invalid('Select an active user with the Nurse role.')
}

async function lockBeds(client, ...ids) {
  const rows = (await client.query('SELECT * FROM beds WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids])).rows
  if (rows.length !== new Set(ids).size) throw missing()
  return new Map(rows.map(row => [row.id, row]))
}

async function lockPatient(client, id) {
  const patient = requireRow(await first(client, 'SELECT id,archived_at FROM patients WHERE id=$1 FOR UPDATE', [id]))
  return patient
}

async function allocation(client, input, wardId) {
  if (input.action === 'admit') {
    const patient = await lockPatient(client, input.patientId)
    if (patient.archived_at) throw invalid('An archived patient cannot be admitted.')
    const bed = requireRow(await first(client, 'SELECT ward_id FROM beds WHERE id=$1', [input.bedId]))
    const ward = await lockWard(client, bed.ward_id)
    const locked = (await lockBeds(client, input.bedId)).get(input.bedId)
    if (!ward.active || !locked.active) throw conflict('The selected bed is unavailable.')
    return first(client, 'INSERT INTO admissions(patient_id,bed_id) VALUES ($1,$2) RETURNING id, version', [patient.id, locked.id])
  }
  const current = requireRow(await first(client, `SELECT a.patient_id,a.bed_id,b.ward_id
    FROM admissions a JOIN beds b ON b.id=a.bed_id WHERE a.id=$1 AND b.ward_id=$2`, [input.admissionId, wardId]))
  const patient = await lockPatient(client, current.patient_id)
  const target = input.action === 'transfer'
    ? requireRow(await first(client, 'SELECT id,ward_id FROM beds WHERE id=$1', [input.bedId])) : null
  if (target?.id === current.bed_id) throw invalid('Select a different bed.')
  const wards = new Map()
  for (const id of [...new Set([wardId, ...(target ? [target.ward_id] : [])])].sort()) wards.set(id, await lockWard(client, id))
  const beds = await lockBeds(client, current.bed_id, ...(target ? [target.id] : []))
  const locked = requireRow(await first(client, 'SELECT * FROM admissions WHERE id=$1 FOR UPDATE', [input.admissionId]))
  requireVersion(locked, input.version)
  if (locked.discharged_at) throw conflict('The admission has already closed.')
  if (target && (patient.archived_at || !wards.get(target.ward_id).active || !beds.get(target.id).active)) {
    throw conflict('The patient or destination bed is unavailable for transfer.')
  }
  const closed = await first(client, `UPDATE admissions SET discharged_at=clock_timestamp(),version=version+1
    WHERE id=$1 RETURNING id, version, discharged_at::text AS transition`, [locked.id])
  if (!target) return { id: closed.id, version: closed.version }
  const opened = await first(client, 'INSERT INTO admissions(patient_id,bed_id,admitted_at) VALUES ($1,$2,$3) RETURNING id, version',
    [patient.id, target.id, closed.transition])
  return { ...opened, previousAdmissionId: closed.id }
}

export function createWardNursing({ pool, auth }) {
  const log = (client, context, action, entity, entityId) => audit(client, {
    actorId: context.identity.id, action, entity, entityId, requestId: context.requestId,
  })

  function write(context, permission, entity, run, transactionClient) {
    const execute = async client => {
      await lockAdminChanges(client)
      await lockUser(client, context.identity.id)
      const actor = await auth.authenticate(context.authorization, client)
      const adminCreate = isAdmin(actor) && ['wards.create', 'wards.beds', 'nurses.create', 'nurses.shifts'].includes(permission)
      if ((!actor.roles.includes('Hospital Administrator') && !adminCreate) || !actor.permissions.includes(permission)) throw forbidden()
      const result = await run(client, actor)
      await log(client, context, permission, entity, result.id)
      return result
    }
    return (transactionClient ? execute(transactionClient) : transaction(pool, execute)).catch(error => {
      if (['admissions_active_patient', 'admissions_active_bed'].includes(error.constraint)) {
        throw conflict('The patient already has an active admission or the selected bed is occupied.')
      }
      if (error.constraint === 'nurse_shifts_no_overlap') throw conflict('This shift overlaps an existing nurse shift.')
      throw error
    })
  }

  return {
    list(resource, filters, context) {
      return transaction(pool, async client => {
        const result = await list(client, resource, context.identity, filters)
        await log(client, context, resource + '.read', resource)
        return result
      })
    },
    detail(resource, id, context) {
      return transaction(pool, async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        const result = requireRow(await detail(client, resource, context.identity, id))
        await log(client, context, resource + '.read', resource, id)
        return result
      })
    },
    save(resource, id, input, context) {
      const ward = resource === 'wards'
      return write(context, resource + (id ? '.update' : '.create'), resource, async (client, actor) => {
        let saved = id
        if (ward && !id) saved = (await first(client, 'INSERT INTO wards(name,type,active) VALUES ($1,$2,$3) RETURNING id',
          [input.name, input.type, input.active])).id
        if (ward && id) {
          requireVersion(await lockWard(client, id), input.version)
          if (input.active === false && await first(client, `SELECT 1 FROM wards w WHERE w.id=$1 AND (
            EXISTS (SELECT 1 FROM beds b JOIN admissions a ON a.bed_id=b.id WHERE b.ward_id=w.id AND a.discharged_at IS NULL)
            OR EXISTS (SELECT 1 FROM nurse_shifts s WHERE s.ward_id=w.id AND s.ends_at > clock_timestamp()))`, [id])) {
            throw conflict('A ward with active admissions or upcoming shifts cannot be deactivated.')
          }
          await client.query('UPDATE wards SET name=COALESCE($2,name),type=COALESCE($3,type),active=COALESCE($4,active),version=version+1 WHERE id=$1',
            [id, input.name, input.type, input.active])
        }
        if (!ward && !id) {
          await activeNurse(client, input.userId)
          saved = (await first(client, 'INSERT INTO nurses(user_id,registration_no,duty_status) VALUES ($1,$2,$3) RETURNING id',
            [input.userId, input.registrationNo, input.dutyStatus])).id
        }
        if (!ward && id) {
          const nurse = await lockNurse(client, id)
          requireVersion(nurse, input.version)
          await activeNurse(client, nurse.user_id)
          await client.query('UPDATE nurses SET registration_no=COALESCE($2,registration_no),duty_status=COALESCE($3,duty_status),version=version+1 WHERE id=$1',
            [id, input.registrationNo, input.dutyStatus])
        }
        return detail(client, resource, actor, saved)
      })
    },
    addBed(id, { bedNo }, context) {
      return write(context, 'wards.beds', 'bed', async client => {
        if (!(await lockWard(client, id)).active) throw conflict('The ward is inactive.')
        return first(client, 'INSERT INTO beds(ward_id,bed_no) VALUES ($1,$2) RETURNING id,bed_no AS "bedNo"', [id, bedNo])
      })
    },
    shift(id, input, context) {
      return write(context, 'nurses.shifts', 'nurse_shift', async client => {
        const nurse = requireRow(await first(client, 'SELECT user_id FROM nurses WHERE id=$1', [id]))
        await activeNurse(client, nurse.user_id)
        if (!(await lockWard(client, input.wardId)).active) throw invalid('Select an active ward.')
        await lockNurse(client, id)
        return first(client, `INSERT INTO nurse_shifts(nurse_id,ward_id,starts_at,ends_at) VALUES ($1,$2,$3,$4)
          RETURNING id,ward_id AS "wardId",starts_at AS "startsAt",ends_at AS "endsAt"`,
        [id, input.wardId, input.startsAt, input.endsAt])
      })
    },
    allocate(input, wardId, context, transactionClient) {
      return write(context, 'admissions.' + input.action, 'admission', async client => {
        const result = await allocation(client, input, wardId)
        if (result.previousAdmissionId) await log(client, context, 'admissions.transfer.close', 'admission', result.previousAdmissionId)
        return result
      }, transactionClient)
    },
  }
}
