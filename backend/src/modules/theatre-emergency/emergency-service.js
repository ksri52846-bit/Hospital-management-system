import { transaction } from '../../config/database.js'
import { isAdmin } from '../authentication/admin.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import * as repository from './emergency-repository.js'

const transitions = {
  triage: 'registered', update: 'triaged', set_doctor: 'registered',
  request_admission: 'triaged', transfer: 'admission_requested', close: 'triaged',
}
const disposition = { request_admission: 'admission_requested', close: 'closed' }

export function createEmergency({ pool, auth, patients, ward }) {
  async function scoped(client, actor, id) {
    const result = await repository.detailEmergency(client, actor, id)
    if (!result) throw missing()
    return result
  }

  function run(context, action, id, write, work) {
    const permission = 'emergency-cases.' + action
    return transaction(pool, async client => {
      if (write) {
        await lockAdminChanges(client)
        await lockUser(client, context.actorId)
      }
      const actor = await auth.authenticate(context.authorization, client)
      if (!actor.permissions.includes(permission)) throw forbidden()
      const result = await work(client, actor)
      await audit(client, { actorId: actor.id, action: permission, entity: 'emergency-cases',
        entityId: id ?? (write ? result.id : null), requestId: context.requestId })
      return result
    })
  }

  return {
    list: (filters, context) => run(context, 'read', null, false,
      (client, actor) => repository.listEmergency(client, actor, filters)),
    detail: (id, context) => run(context, 'read', id, false, (client, actor) => scoped(client, actor, id)),
    register: ({ patientId }, context) => run(context, 'create', null, true, async (client, actor) => {
      if (!actor.roles.includes('Receptionist') && !isAdmin(actor)) throw forbidden()
      const patient = patientId ? await repository.activePatient(client, patientId)
        : await patients.registerProvisional(client, actor, context.requestId)
      if (!patient) throw missing()
      const { id } = await repository.insertCase(client, patient.id)
      return scoped(client, actor, id)
    }),
    change: (id, permission, input, context) => run(context, permission, id, true, async (client, actor) => {
      const administrative = permission === 'assign' || permission === 'transfer'
      if (!actor.roles.includes(administrative ? 'Hospital Administrator' : 'Doctor')) throw forbidden()
      const row = await repository.lockCase(client, id)
      if (!row || (!administrative && row.doctor_user_id !== actor.id)) throw missing()
      if (row.version !== input.version) throw conflict('This case changed. Reload and try again.')
      const required = transitions[input.action]
      if (required ? row.status !== required : !['registered', 'triaged'].includes(row.status)) {
        throw conflict('This action is unavailable in the current case status.')
      }
      switch (input.action) {
        case 'set_doctor':
          if (!await repository.activeClinician(client, input.doctorId, true)) throw invalid('Select an available doctor.')
          await repository.setDoctor(client, id, input.doctorId)
          break
        case 'add_nurse':
          if (!await repository.activeClinician(client, input.nurseId, false)) throw invalid('Select an active nurse.')
          await repository.setNurse(client, id, input.nurseId, false)
          break
        case 'remove_nurse':
          await repository.setNurse(client, id, input.nurseId, true)
          break
        case 'triage':
        case 'update':
          await repository.setTriage(client, id, input)
          break
        case 'request_admission':
        case 'close':
          await repository.setDisposition(client, id, disposition[input.action], input.reason)
          break
        case 'transfer': {
          const admission = await ward.allocate({ action: 'admit', patientId: row.patient_id, bedId: input.bedId },
            null, { ...context, identity: actor }, client)
          await repository.setDisposition(client, id, 'transferred', null, admission.id)
          break
        }
        default:
          throw invalid('Select a supported case action.')
      }
      return scoped(client, actor, id)
    }),
  }
}
