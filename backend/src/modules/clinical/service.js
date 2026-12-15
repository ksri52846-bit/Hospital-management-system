import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { lockAssignedCare } from '../scheduling/clinical-scope.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import * as repository from './repository.js'

export function createClinical({ pool, auth }) {
  const log = (client, context, resource, action, entityId) => audit(client, {
    actorId: context.identity.id, requestId: context.requestId, action: resource + '.' + action,
    entity: resource === 'records' ? 'medical_record' : resource, entityId,
  })

  async function scoped(client, resource, identity, id, lock = false) {
    const row = await repository.detail(client, resource, identity, id, lock)
    if (!row) throw missing()
    return row
  }

  function write(context, resource, action, work) {
    return transaction(pool, async client => {
      // Identity mutations share this lock. Acquire it before clinical and scheduling rows.
      await lockAdminChanges(client)
      await lockUser(client, context.identity.id)
      const identity = await auth.authenticate(context.authorization, client)
      if (!identity.roles.includes('Doctor') || !identity.permissions.includes(resource + '.' + action)) throw forbidden()
      const id = await work(client, identity)
      await log(client, context, resource, action, id)
      return scoped(client, resource, identity, id)
    })
  }

  async function current(client, identity, id, version) {
    const row = await scoped(client, 'records', identity, id, true)
    if (row.version !== version) throw conflict('The record changed. Reload and try again.')
    return row
  }

  return {
    list(resource, filters, context) {
      return transaction(pool, async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        const result = await repository.list(client, resource, context.identity, filters)
        await log(client, context, resource, 'read')
        return result
      })
    },
    async detail(resource, id, context) {
      const { identity } = context
      const record = await scoped(pool, resource, identity, id)
      if (resource === 'records' && identity.permissions.includes('lab-orders.read')) {
        record.labResults = await repository.releasedResults(pool, identity, record)
      }
      await log(pool, context, resource, 'read', id)
      return record
    },
    create(resource, input, context) {
      return write(context, resource, 'create', async (client, identity) => {
        if (input.medicalRecordId) {
          const record = await scoped(client, 'records', { ...identity, roles: ['Doctor'] }, input.medicalRecordId)
          if (record.patientId !== input.patientId || record.doctorId !== input.doctorId) throw missing()
        }
        if (!await lockAssignedCare(client, input, identity.id)) throw missing()
        if (resource === 'records') return repository.insertRecord(client, input)
        const id = await repository.insertOrder(client, input)
        if (!id) throw invalid('Select an available laboratory test.')
        return id
      })
    },
    update(id, { version, notes }, context) {
      return write(context, 'records', 'update', async (client, identity) => {
        const row = await current(client, identity, id, version)
        if (row.status !== 'draft') throw invalid('Only draft notes can be edited.')
        await repository.updateNotes(client, id, notes)
        return id
      })
    },
    action(id, input, context) {
      return write(context, 'records', input.action, async (client, identity) => {
        const row = await current(client, identity, id, input.version)
        if (input.action === 'amend') {
          if (row.status === 'draft') throw invalid('Sign the note before creating an amendment.')
          return repository.insertRecord(client, { ...row, previousRecordId: id, reason: input.reason })
        }
        if (input.action === 'sign' && (row.status !== 'draft' || !row.notes.trim())) {
          throw invalid('Enter encounter notes in a draft before signing.')
        }
        if (input.action === 'release' && row.status !== 'signed') throw invalid('Sign the note before releasing it.')
        await repository.advance(client, id, input.action)
        return id
      })
    },
    async files(id, context) {
      await scoped(pool, 'records', context.identity, id)
      const result = await repository.files(pool, context.identity, id)
      await log(pool, context, 'records', 'files.read', id)
      return result
    },
    async catalog(context) {
      const result = await repository.catalog(pool)
      await log(pool, context, 'lab-tests', 'read')
      return result
    },
  }
}
