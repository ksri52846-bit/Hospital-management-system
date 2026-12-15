import assert from 'node:assert/strict'
import test from 'node:test'
import { dashboard, canEnterAdmin, portals, destination, canEnter } from '../src/modules/authentication/portals.js'

test('only Super Admin enters the admin dashboard', () => {
  assert.equal(dashboard, '/admin/dashboard')
  assert.ok(canEnterAdmin({ roles: ['Super Admin'] }))
  for (const role of ['Doctor', 'Patient', 'Hospital Administrator', 'Nurse', 'Receptionist', 'Pharmacist', 'Billing Staff', 'Laboratory Technician']) {
    assert.equal(canEnterAdmin({ roles: [role] }), false)
  }
  assert.equal(canEnterAdmin(null), false)
})

test('portal selection routes to a guarded dashboard and never changes role', () => {
  assert.deepEqual(portals.map(p => p.id), ['doctor', 'staff'])
  for (const [role, id] of [['Doctor', 'doctor'], ['Receptionist', 'staff'],
    ['Hospital Administrator', 'staff'], ['Laboratory Technician', 'staff'], ['Pharmacist', 'staff'], ['Billing Staff', 'staff'],
    ['Super Admin', 'admin']]) {
    const user = { roles: [role] }
    assert.equal(destination(user), '/' + id + '/dashboard')
    assert.equal(destination(user, 'https://example.invalid'), destination(user))
    for (const portal of portals) {
      assert.equal(destination(user, portal.id), portal.home)
      assert.equal(canEnter(user, portal), portal.id === id)
      assert.deepEqual(user.roles, [role])
    }
  }
})

test('retired portals have no destination and do not grant staff access', () => {
  for (const role of ['Nurse', 'Patient']) {
    const user = { roles: [role] }
    assert.equal(destination(user, role.toLowerCase()), undefined)
    assert.ok(portals.every(portal => !canEnter(user, portal)))
    assert.equal(destination({ roles: [role, 'Doctor'] }, role.toLowerCase()), '/doctor/dashboard')
  }
})
