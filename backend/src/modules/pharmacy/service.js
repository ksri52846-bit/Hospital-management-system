import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { ownsPrescribingEncounter } from '../clinical/prescription-scope.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import * as repository from './repository.js'
import { isAdmin } from '../authentication/admin.js'

export function createPharmacy({ pool, auth, timeZone = 'UTC' }) {
  function log(client, context, resource, action, id) {
    return audit(client, {
      actorId: context.identity.id, requestId: context.requestId, action: resource + '.' + action,
      entity: resource === 'prescriptions' ? 'prescription' : 'medicine', entityId: id,
    })
  }

  async function detail(client, resource, actor, id) {
    if (resource === 'prescriptions') {
      const row = await repository.readPrescription(client, actor, id)
      if (!row) throw missing()
      return { ...row, items: await repository.items(client, id) }
    }
    const row = await repository.readMedicine(client, timeZone, id)
    if (!row) throw missing()
    if (actor.roles.includes('Pharmacist')) {
      row.batches = await repository.inventory(client, id, timeZone)
      row.movements = await repository.stockHistory(client, id)
    }
    return row
  }

  function write(context, resource, action, role, work) {
    return transaction(pool, async client => {
      await lockAdminChanges(client)
      await lockUser(client, context.identity.id)
      const actor = await auth.authenticate(context.authorization, client)
      const catalogCreate = resource === 'medicines' && action === 'create' && isAdmin(actor)
      if ((!actor.roles.includes(role) && !catalogCreate) || !actor.permissions.includes(resource + '.' + action)) throw forbidden()
      const { id, replay = false } = await work(client, actor)
      if (!replay) await log(client, context, resource, action, id)
      return detail(client, resource, actor, id)
    })
  }

  function expectVersion(row, version) {
    if (row.version !== version) throw conflict('This entry changed. Reload it and try again.')
  }

  async function ownedPrescription(client, actor, id, version) {
    const row = await repository.lockPrescription(client, id)
    if (!row || !await ownsPrescribingEncounter(client, { recordId: row.record_id, doctorId: row.doctor_id }, actor.id)) {
      throw missing()
    }
    expectVersion(row, version)
    return row
  }

  async function insertItems(client, id, items) {
    for (const item of items) {
      if (!await repository.addItem(client, id, item)) throw invalid('Select an existing medicine.')
    }
  }

  async function dispense(client, id, { version, key }, actor) {
    const row = await repository.lockPrescription(client, id)
    if (!row || row.status === 'draft' || row.status === 'cancelled') throw missing()
    if (row.status === 'dispensed' && row.dispensed_by === actor.id && row.dispense_key === key &&
      version === row.version - 1) return { id, replay: true }
    expectVersion(row, version)
    if (row.status !== 'signed') throw conflict('This prescription has already been dispensed.')
    const items = await repository.items(client, id)
    if (!items.length) throw conflict('The prescription has no items.')
    const medicineIds = [...new Set(items.map(item => item.medicineId))].sort()
    for (const medicineId of medicineIds) await repository.lockMedicine(client, medicineId)
    const day = await repository.localDate(client, timeZone)
    for (const medicineId of medicineIds) {
      const batches = await repository.batches(client, medicineId, day)
      for (const item of items.filter(entry => entry.medicineId === medicineId)) {
        let remaining = item.quantity
        for (const batch of batches) {
          if (remaining === 0) break
          const quantity = Math.min(remaining, batch.quantity)
          if (quantity === 0) continue
          await repository.decrement(client, batch.id, quantity)
          await repository.movement(client, batch.id, item.id, -quantity, 'dispense', actor.id)
          remaining -= quantity
          batch.quantity -= quantity
        }
        if (remaining !== 0) throw conflict('Available stock is insufficient to dispense this prescription.')
      }
    }
    if (await repository.localDate(client, timeZone) !== day) throw conflict('Inventory eligibility changed. Reload and try again.')
    await repository.markDispensed(client, id, actor.id, key)
    return { id }
  }

  return {
    list(resource, filters, context) {
      return transaction(pool, async client => {
        const result = await repository.list(client, resource, context.identity, timeZone, filters)
        await log(client, context, resource, 'read')
        return result
      })
    },
    detail(resource, id, context) {
      return transaction(pool, async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        const result = await detail(client, resource, context.identity, id)
        await log(client, context, resource, 'read', id)
        return result
      })
    },
    create(resource, input, context) {
      if (resource === 'medicines') return write(context, resource, 'create', 'Pharmacist', client => repository.addMedicine(client, input))
      return write(context, resource, 'create', 'Doctor', async (client, actor) => {
        if (!await ownsPrescribingEncounter(client, input, actor.id)) throw missing()
        const result = await repository.insertPrescription(client, input)
        await insertItems(client, result.id, input.items)
        return result
      })
    },
    update(resource, id, input, context) {
      if (resource === 'medicines') return write(context, resource, 'update', 'Pharmacist', async client => {
        const row = await repository.lockMedicine(client, id)
        if (!row) throw missing()
        expectVersion(row, input.version)
        await repository.updateMedicine(client, id, input)
        return { id }
      })
      return write(context, resource, 'update', 'Doctor', async (client, actor) => {
        const row = await ownedPrescription(client, actor, id, input.version)
        if (row.status !== 'draft') throw invalid('Only drafts can be edited.')
        await repository.clearItems(client, id)
        await insertItems(client, id, input.items)
        await repository.touchPrescription(client, id)
        return { id }
      })
    },
    addItem(id, input, context) {
      return write(context, 'prescriptions', 'update', 'Doctor', async (client, actor) => {
        const row = await ownedPrescription(client, actor, id, input.version)
        if (row.status !== 'draft') throw invalid('Only drafts can be edited.')
        const existing = await repository.items(client, id)
        if (existing.length >= 30) throw invalid('A prescription can contain up to 30 items.')
        await insertItems(client, id, [input])
        await repository.touchPrescription(client, id)
        return { id }
      })
    },
    action(id, input, context) {
      const resource = 'prescriptions'
      if (input.action === 'dispense') {
        return write(context, resource, 'dispense', 'Pharmacist', (client, actor) => dispense(client, id, input, actor))
      }
      return write(context, resource, input.action, 'Doctor', async (client, actor) => {
        const row = await ownedPrescription(client, actor, id, input.version)
        if (input.action === 'sign') {
          if (row.status !== 'draft' || !(await repository.items(client, id)).length) {
            throw invalid('Add at least one item to a draft before signing.')
          }
          await repository.sign(client, id)
        } else {
          if (row.status !== 'draft' && row.status !== 'signed') throw invalid('This prescription cannot be cancelled.')
          await repository.cancel(client, id, input.reason)
        }
        return { id }
      })
    },
    receive(id, input, context) {
      return write(context, 'medicines', 'receive', 'Pharmacist', async client => {
        const medicine = await repository.lockMedicine(client, id)
        if (!medicine) throw missing()
        if (input.version !== undefined) expectVersion(medicine, input.version)
        if (input.expiryDate <= await repository.localDate(client, timeZone)) throw invalid('Enter a future expiry date.')
        const batch = await repository.receive(client, id, input)
        await repository.movement(client, batch.id, null, input.quantity, 'receipt', context.identity.id)
        await repository.touchMedicine(client, id)
        return { id }
      })
    },
  }
}
