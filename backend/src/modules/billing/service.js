import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import { lockAdminChanges, lockUser } from '../users/repository.js'
import * as repo from './repository.js'
import { isAdmin } from '../authentication/admin.js'

const cents = value => BigInt(value.replace('.', ''))

export function ownerScope(actor, operation) {
  if (!actor.permissions.includes('bills.' + operation)) throw forbidden()
  if (actor.roles.includes('Billing Staff')) return null
  if (isAdmin(actor) && ['read', 'create'].includes(operation)) return null
  if (operation === 'read') {
    if (actor.roles.includes('Hospital Administrator')) return null
    if (actor.roles.includes('Patient') && actor.id) return actor.id
  }
  throw forbidden()
}

export async function postPayment(client, bill, actor, input) {
  const previous = await repo.replay(client, bill.id, actor, input)
  if (previous) {
    const { equivalent, ...receipt } = previous
    if (!equivalent) throw conflict('This payment key was already used for a different request.')
    return receipt
  }
  if (bill.status !== 'issued') throw conflict('Only issued bills with an outstanding balance accept payments.')
  const remaining = cents(bill.balance) - cents(input.amount)
  if (remaining < 0n) throw conflict('Payment exceeds the outstanding balance.')
  const receipt = await repo.payment(client, bill.id, actor, input)
  await repo.advance(client, bill.id, remaining === 0n ? 'paid' : 'issued')
  return receipt
}

async function change(client, bill, operation, input) {
  if (bill.version !== input.version) throw conflict('The bill changed. Refresh before continuing.')
  if (operation === 'reconcile') {
    if (bill.status !== 'paid' || cents(bill.balance) !== 0n) throw conflict('Only a fully paid bill can be reconciled.')
    await repo.advance(client, bill.id, 'reconciled')
    return
  }
  if (bill.status !== 'draft') throw conflict('Only draft bills can be edited or issued.')
  if (operation === 'issue') {
    if (cents(bill.total) <= 0n) throw invalid('Add an item before issuing this bill.')
    await repo.advance(client, bill.id, 'issued')
  } else if (operation === 'update') {
    if (!await repo.saveItem(client, bill.id, input)) throw missing()
    await repo.advance(client, bill.id, 'draft')
  } else throw forbidden()
}

export function createBilling({ pool, auth, patients }) {
  return function execute(context, operation, id, input) {
    return transaction(pool, async client => {
      if (operation === 'read') {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      } else {
        await lockAdminChanges(client)
        await lockUser(client, context.actorId)
      }
      const actor = await auth.authenticate(context.authorization, client)
      const owner = ownerScope(actor, operation)
      let result
      if (operation === 'create') {
        await patients.requireBillingPatient(client, actor, input.patientId)
        id = (await repo.create(client, input.patientId)).id
      } else if (operation !== 'read') {
        if (!await repo.lock(client, id)) throw missing()
        const bill = await repo.summary(client, owner, id)
        if (operation === 'pay') result = await postPayment(client, bill, actor.id, input)
        else await change(client, bill, operation, input)
      }
      result ??= id ? await repo.detail(client, owner, id) : await repo.list(client, owner, input)
      if (!result) throw missing()
      await audit(client, { actorId: actor.id, action: 'bills.' + operation, entity: 'bill',
        entityId: id, requestId: context.requestId })
      return result
    })
  }
}
