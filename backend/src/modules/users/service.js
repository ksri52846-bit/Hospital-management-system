import { transaction } from '../../config/database.js'
import { audit } from '../../middleware/audit.js'
import { conflict, forbidden, invalid, missing } from '../../middleware/http.js'
import * as users from './repository.js'

export function createUsers({ pool, auth }) {
  async function write(context, permission, work) {
    return transaction(pool, async client => {
      await users.lockAdminChanges(client)
      await users.lockUser(client, context.actorId)
      const identity = await auth.authenticate(context.authorization, client)
      if (!identity.permissions.includes(permission)) throw forbidden()
      return work(client)
    })
  }
  async function target(client, id, version) {
    const row = await users.lockUser(client, id)
    if (!row) throw missing()
    if (row.version !== version) throw conflict('The account changed. Reload and try again.')
    return { account: await users.findUser(client, id) }
  }
  async function retainAdmin(client) {
    if (!(await users.activeAdmins(client)).total) throw conflict('At least one Super Admin must remain active.')
  }
  return {
    async list(filters, context) {
      const { data, total } = await users.listUsers(pool, filters)
      await audit(pool, { ...context, action: 'users.read' })
      return { data, meta: { page: filters.page, limit: filters.limit, total } }
    },
    async detail(id, context) {
      const user = await users.findUser(pool, id)
      if (!user) throw missing()
      await audit(pool, { ...context, action: 'users.read', entityId: id })
      return user
    },
    async roles(context) {
      const roles = await users.listRoles(pool)
      await audit(pool, { ...context, action: 'roles.read', entity: 'role' })
      return roles
    },
    async create(email, context) {
      return write(context, 'users.create', async client => {
        const account = await users.insertUser(client, email, null, false)
        if (!account) throw conflict('An account with that email already exists.')
        const { id } = account
        await audit(client, { ...context, action: 'users.create', entityId: id })
        return users.findUser(client, id)
      })
    },
    update(id, { email, version }, context) {
      return write(context, 'users.update', async client => {
        const { account } = await target(client, id, version)
        if (id === context.actorId) throw forbidden()
        if (account.email === email) return account
        if (account.pendingRegistration) throw conflict('A pending registration email cannot be changed.')
        await users.updateUser(client, id, { email })
        await auth.revokeUserAccess(client, id)
        await audit(client, { ...context, action: 'users.update', entityId: id })
        return users.findUser(client, id)
      })
    },
    async action(id, { action, version, reason, newPassword }, context) {
      const permission = 'users.' + action
      const identity = await auth.authenticate(context.authorization)
      if (!identity.permissions.includes(permission)) throw forbidden()
      if (id === context.actorId || newPassword !== undefined) throw forbidden()
      return write(context, permission, async client => {
        const { account } = await target(client, id, version)
        const active = action === 'activate'
        if (active === account.active) throw invalid('The account is already in that state.')
        if (active && !account.roles.length) throw invalid('Assign a staff role before activation.')
        const finishRegistration = active && account.pendingRegistration
        await users.updateUser(client, id, { active, finishRegistration })
        await retainAdmin(client)
        if (!active) await auth.revokeUserAccess(client, id)
        await audit(client, { ...context, action: permission, entityId: id, reason })
        return users.findUser(client, id)
      })
    },
    assign(id, { roleIds: ids, version }, context) {
      return write(context, 'roles.assign', async client => {
        if (id === context.actorId) throw forbidden()
        const { account } = await target(client, id, version)
        const roles = await users.listRoles(client)
        if (!ids.every(id => roles.some(role => role.id === id && role.name !== 'Patient'))) throw invalid('Select valid staff roles.')
        if (ids.length === account.roles.length && ids.every(id => account.roles.some(role => role.id === id))) return account
        if (!(await users.advanceRoleVersion(client, id, version)).rowCount) throw conflict('The account changed. Reload and try again.')
        await users.changeRoles(client, id, ids)
        await retainAdmin(client)
        await auth.revokeUserAccess(client, id)
        await audit(client, { ...context, action: 'roles.assign', entityId: id })
        return users.findUser(client, id)
      })
    },
  }
}
