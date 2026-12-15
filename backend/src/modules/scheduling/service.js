import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, HttpError, invalid, missing } from '../../middleware/http.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import * as repository from './repository.js'
import { isAdmin } from '../authentication/admin.js'

const entities = { patients: 'patient', doctors: 'doctor', appointments: 'appointment' }
const unavailable = () => new HttpError(409, 'SLOT_UNAVAILABLE', 'The slot is no longer available.')

export function createScheduling({ pool, auth, timeZone = 'UTC' }) {
  async function scoped(client, resource, id, identity) {
    const row = await repository.read(client, resource, identity, id)
    if (!row) throw missing()
    return row
  }

  function record(client, context, resource, action, id, reason) {
    return audit(client, { ...context, entity: entities[resource], entityId: id, action: resource + '.' + action, reason })
  }

  async function write(context, resource, action, work) {
    try {
      return await transaction(pool, async client => {
        // Account mutations share this lock. Acquire it before domain rows.
        await lockAdminChanges(client)
        await lockUser(client, context.actorId)
        const identity = await auth.authenticate(context.authorization, client)
        if (!identity.permissions.includes(resource + '.' + action)) throw forbidden()
        const { data, id, reason } = await work(client, identity)
        await record(client, context, resource, action, id, reason)
        return data ?? scoped(client, resource, id, identity)
      })
    } catch (error) {
      if (error.constraint === 'appointments_active_slot') throw unavailable()
      if (error.constraint === 'doctor_slots_no_overlap') throw conflict('The slot overlaps an existing slot.')
      throw error
    }
  }

  async function current(client, resource, id, version, identity) {
    await scoped(client, resource, id, identity)
    const row = await repository.lock(client, resource, id)
    if (row.version !== version) throw conflict('The record changed. Reload and try again.')
    return row
  }

  async function book(client, identity, patientId, slotId) {
    const patient = await repository.lock(client, 'patients', patientId)
    if (!patient || (!identity.roles.includes('Receptionist') && !isAdmin(identity) && patient.user_id !== identity.id)) throw missing()
    if (patient.archived_at) throw conflict('The patient is archived.')
    const reference = await repository.slot(client, slotId)
    if (!reference) throw missing()
    const doctor = await repository.lock(client, 'doctors', reference.doctor_id)
    const slot = await repository.lock(client, 'doctor_slots', slotId)
    if (doctor.availability !== 'available' || !(await repository.doctorAccount(client, doctor.user_id)) ||
        slot.status !== 'published' || slot.starts_at <= new Date() || await repository.occupied(client, slotId)) throw unavailable()
    return repository.insertBooking(client, patientId, slotId)
  }

  async function changeAvailability(client, row, input) {
    if (input.availability && input.availability !== 'available' && await repository.hasFutureBookings(client, row.id)) {
      throw conflict('Resolve active bookings before changing availability.')
    }
    await repository.changeDoctor(client, row.id, input)
  }

  return {
    async requireBillingPatient(client, actor, id) {
      if ((!actor.roles.includes('Billing Staff') && !isAdmin(actor)) || !actor.permissions.includes('patients.read') ||
          !actor.permissions.includes('bills.create')) throw forbidden()
      const patient = await repository.lock(client, 'patients', id)
      if (!patient || patient.archived_at) throw missing()
    },
    async registerProvisional(client, actor, requestId) {
      if ((!actor.roles.includes('Receptionist') && !isAdmin(actor)) || !actor.permissions.includes('emergency-cases.create')) throw forbidden()
      const patient = await repository.insertProvisionalPatient(client)
      await audit(client, { actorId: actor.id, action: 'patients.provisional.create', entity: 'patients',
        entityId: patient.id, requestId })
      return patient
    },
    async list(resource, filters, context) {
      const result = await repository.list(pool, resource, context.identity, filters, timeZone)
      await record(pool, context, resource, 'read')
      return result
    },
    async detail(resource, id, context) {
      const data = await scoped(pool, resource, id, context.identity)
      await record(pool, context, resource, 'read', id)
      return data
    },
    create(resource, input, context) {
      return write(context, resource, 'create', async (client, identity) => {
        if (resource === 'patients') return repository.insertPatient(client, input)
        if (resource === 'appointments') return book(client, identity, input.patientId, input.slotId)
        if (!(await repository.doctorAccount(client, input.userId))) throw invalid('Select an active doctor account.')
        return repository.insertDoctor(client, input)
      })
    },
    update(resource, id, input, context) {
      return write(context, resource, 'update', async (client, identity) => {
        const row = await current(client, resource, id, input.version, identity)
        if (resource === 'patients') {
          if (row.archived_at) throw conflict('The patient is archived.')
          await repository.changePatient(client, id, input)
        } else if (resource === 'doctors') {
          if (row.availability === 'inactive' && input.availability) throw invalid('Inactive doctors cannot change availability.')
          await changeAvailability(client, row, input)
        } else {
          throw forbidden()
        }
        return { id }
      })
    },
    action(resource, id, input, context) {
      return write(context, resource, input.action, async (client, identity) => {
        const row = await current(client, resource, id, input.version, identity)
        if (resource === 'doctors') {
          if (row.availability === 'inactive') throw invalid('The doctor is already inactive.')
          await changeAvailability(client, row, { availability: 'inactive' })
        } else if (resource === 'appointments') {
          if (input.action === 'complete' && !identity.roles.includes('Doctor')) throw forbidden()
          if (input.action === 'complete') {
            const slot = await repository.slot(client, row.slot_id)
            const doctor = await repository.lock(client, 'doctors', slot.doctor_id)
            if (doctor.user_id !== identity.id) throw missing()
          }
          if (['reschedule', 'cancel'].includes(input.action) && !identity.roles.includes('Receptionist')) {
            const patient = await repository.lock(client, 'patients', row.patient_id)
            if (patient.user_id !== identity.id) throw missing()
          }
          const expected = input.action === 'complete' ? 'checked_in' : 'booked'
          if (row.status !== expected) throw invalid('This action is unavailable for the current status.')
          if (input.action === 'reschedule') {
            const replacement = await book(client, identity, row.patient_id, input.slotId)
            await repository.changeBooking(client, id, 'cancelled', 'rescheduled')
            await record(client, context, resource, 'reschedule', id, 'rescheduled')
            return replacement
          }
          const next = { cancel: 'cancelled', check_in: 'checked_in', complete: 'completed' }
          await repository.changeBooking(client, id, next[input.action], input.reason ?? null)
        } else {
          if (row.archived_at) throw invalid('The patient is already archived.')
          if (await repository.patientHasBookings(client, id)) throw conflict('Resolve active bookings before archiving the patient.')
          await repository.archivePatient(client, id)
        }
        return { id, reason: input.reason }
      })
    },
    async slots(id, context) {
      await scoped(pool, 'doctors', id, context.identity)
      const data = await repository.availableSlots(pool, id)
      await record(pool, context, 'doctors', 'slots.read', id)
      return data
    },
    publish(id, input, context) {
      return write(context, 'doctors', 'slots.publish', async client => {
        const doctor = await repository.lock(client, 'doctors', id)
        if (!doctor) throw missing()
        if (doctor.availability !== 'available' || !(await repository.doctorAccount(client, doctor.user_id))) throw unavailable()
        if (Date.parse(input.startsAt) <= Date.now() || Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
          throw invalid('Choose a future start and an end after the start.')
        }
        return { id, data: await repository.publishSlot(client, id, input) }
      })
    },
  }
}
