import { transaction } from '../../config/database.js'
import { isAdmin } from '../authentication/admin.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import { detail, first, list, rows } from './repository.js'

const transitions = {
  confirm: { from: ['scheduled'], to: 'confirmed' },
  start: { from: ['confirmed'], to: 'in_progress' },
  complete: { from: ['in_progress'], to: 'completed' },
  cancel: { from: ['scheduled', 'confirmed'], to: 'cancelled' },
}

async function availablePatient(client, id) {
  if (!await first(client, 'SELECT id FROM patients WHERE id=$1 AND archived_at IS NULL', [id])) throw missing()
}

export async function validateSchedule(client, schedule, staffIds) {
  const { id, theatreId, doctorId, startsAt, endsAt } = schedule
  if (!(Date.parse(startsAt) < Date.parse(endsAt)) || Date.parse(startsAt) <= Date.now()) {
    throw invalid('Select a future window with an end after its start.')
  }
  const theatre = await first(client, 'SELECT id FROM theatres WHERE id=$1 AND active', [theatreId])
  const doctor = await first(client, 'SELECT user_id FROM doctors WHERE id=$1', [doctorId])
  if (!theatre || !doctor) throw invalid('Select an available theatre and doctor.')

  const team = [...new Set([doctor.user_id, ...staffIds])]
  const available = await rows(client, `
    SELECT u.id FROM users u
    WHERE u.id=ANY($1::uuid[]) AND u.active AND (
      EXISTS (SELECT 1 FROM doctors d JOIN user_roles ur ON ur.user_id=d.user_id JOIN roles r ON r.id=ur.role_id
        WHERE d.user_id=u.id AND r.name='Doctor' AND d.availability='available'
          AND NOT EXISTS (SELECT 1 FROM doctor_slots ds JOIN appointments a ON a.slot_id=ds.id
            WHERE ds.doctor_id=d.id AND a.status IN ('booked','checked_in')
              AND ds.starts_at<$3 AND ds.ends_at>$2))
      OR (u.id<>$4 AND EXISTS (SELECT 1 FROM nurses n JOIN user_roles ur ON ur.user_id=n.user_id
        JOIN roles r ON r.id=ur.role_id WHERE n.user_id=u.id AND r.name='Nurse'
          AND NOT EXISTS (SELECT 1 FROM nurse_shifts ns WHERE ns.nurse_id=n.id
            AND ns.starts_at<$3 AND ns.ends_at>$2)))
    )
  `, [team, startsAt, endsAt, doctor.user_id])
  if (available.length !== team.length) throw conflict('A member of the selected team is unavailable.')

  const overlap = await first(client, `
    SELECT 1 FROM surgeries s JOIN doctors d ON d.id=s.doctor_id
    WHERE s.id IS DISTINCT FROM $1 AND s.status IN ('scheduled','confirmed','in_progress')
      AND s.starts_at<$3 AND s.ends_at>$2 AND (
        s.theatre_id=$4 OR d.user_id=ANY($5::uuid[]) OR EXISTS (
          SELECT 1 FROM surgery_staff a WHERE a.surgery_id=s.id AND a.user_id=ANY($5::uuid[])
        )
      ) LIMIT 1
  `, [id ?? null, startsAt, endsAt, theatreId, team])
  if (overlap) throw conflict('The theatre or a member of the team is already scheduled.')
  return doctor.user_id
}

export function createTheatreEmergency({ pool, auth, timeZone = 'UTC' }) {
  const record = (client, context, permission, id) => audit(client, {
    actorId: context.actorId, action: permission, entity: permission.split('.')[0],
    entityId: id, requestId: context.requestId, reason: permission === 'surgeries.cancel' ? 'schedule_cancelled' : null,
  })

  function run(context, permission, id, work, write = false) {
    return transaction(pool, async client => {
      // Use the same lock order as identity, scheduling and ward writes.
      if (write) {
        await lockAdminChanges(client)
        await lockUser(client, context.actorId)
      }
      const actor = await auth.authenticate(context.authorization, client)
      if (!actor.permissions.includes(permission)) throw forbidden()
      const result = await work(client, actor)
      await record(client, context, permission, id ?? (write ? result.id : null))
      return result
    })
  }

  async function scoped(client, actor, id) {
    const result = await detail(client, actor, id)
    if (!result) throw missing()
    return result
  }

  function requireRole(actor, role) {
    if (!actor.roles.includes(role)) throw forbidden()
  }

  async function current(client, actor, id, version) {
    const row = await scoped(client, actor, id)
    if (version !== undefined && row.version !== version) throw conflict('This surgery changed. Reload and try again.')
    return row
  }

  const staff = async (client, id) => (await rows(client, 'SELECT user_id FROM surgery_staff WHERE surgery_id=$1', [id]))
    .map(row => row.user_id)

  return {
    list: (filters, context) => run(context, 'surgeries.read', null,
      (client, actor) => list(client, actor, filters, timeZone)),
    detail: (id, context) => run(context, 'surgeries.read', id,
      (client, actor) => scoped(client, actor, id)),
    theatres: context => run(context, 'surgeries.read', null, (client, actor) => rows(client, `
      SELECT t.id,t.name,t.active FROM theatres t WHERE $1 OR EXISTS (
        SELECT 1 FROM surgeries s JOIN doctors d ON d.id=s.doctor_id WHERE s.theatre_id=t.id AND
          (($3 AND d.user_id=$2) OR ($4 AND EXISTS (
            SELECT 1 FROM surgery_staff a WHERE a.surgery_id=s.id AND a.user_id=$2))))
      ORDER BY t.name,t.id
    `, [actor.roles.includes('Hospital Administrator') || isAdmin(actor), actor.id, actor.roles.includes('Doctor'), actor.roles.some(role => role === 'Doctor' || role === 'Nurse')])),
    save: (id, input, context) => run(context, id ? 'surgeries.update' : 'surgeries.create', id, async (client, actor) => {
      if (id || !isAdmin(actor)) requireRole(actor, 'Hospital Administrator')
      const previous = id ? await current(client, actor, id, input.version) : null
      if (previous && previous.status !== 'scheduled') throw conflict('Only a scheduled surgery may be edited.')
      const next = { ...previous, ...input }
      await availablePatient(client, next.patientId)
      const team = id ? await staff(client, id) : []
      const lead = await validateSchedule(client, next, team)
      if (team.includes(lead)) throw conflict('The selected lead doctor is already on the team.')
      const fields = [next.theatreId, next.doctorId, next.procedureName, next.startsAt, next.endsAt]
      if (id) {
        await client.query(`UPDATE surgeries SET theatre_id=$1,doctor_id=$2,procedure_name=$3,starts_at=$4,
          ends_at=$5,version=version+1 WHERE id=$6`, [...fields, id])
        return scoped(client, actor, id)
      }
      const saved = await first(client, `INSERT INTO surgeries(theatre_id,doctor_id,procedure_name,starts_at,ends_at,patient_id)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [...fields, next.patientId])
      return scoped(client, actor, saved.id)
    }, true),
    assign: (id, { userId }, context) => run(context, 'surgeries.staff', id, async (client, actor) => {
      requireRole(actor, 'Hospital Administrator')
      const surgery = await current(client, actor, id)
      if (surgery.status !== 'scheduled') throw conflict('Only a scheduled surgery can receive staff.')
      const team = await staff(client, id)
      if (team.includes(userId)) return { surgeryId: id, userId, version: surgery.version }
      const lead = await validateSchedule(client, surgery, [...team, userId])
      if (lead === userId) throw invalid('The lead doctor is already part of the surgery.')
      await client.query('INSERT INTO surgery_staff(surgery_id,user_id) VALUES ($1,$2)', [id, userId])
      const result = await first(client, 'UPDATE surgeries SET version=version+1 WHERE id=$1 RETURNING version', [id])
      return { surgeryId: id, userId, version: result.version }
    }, true),
    action: (id, input, context) => run(context, 'surgeries.' + input.action, id, async (client, actor) => {
      const surgery = await current(client, actor, id, input.version)
      if (input.action === 'cancel') {
        requireRole(actor, 'Hospital Administrator')
      } else {
        requireRole(actor, 'Doctor')
        if (!await first(client, 'SELECT id FROM doctors WHERE id=$1 AND user_id=$2', [surgery.doctorId, actor.id])) {
          throw missing()
        }
      }
      const transition = transitions[input.action]
      if (!transition.from.includes(surgery.status)) throw conflict('The surgery cannot take this action in its current state.')
      if (input.action === 'confirm') await validateSchedule(client, surgery, await staff(client, id))
      await client.query('UPDATE surgeries SET status=$2,cancellation_reason=$3,version=version+1 WHERE id=$1',
        [id, transition.to, input.reason ?? null])
      return scoped(client, actor, id)
    }, true),
  }
}
