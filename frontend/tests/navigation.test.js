import assert from 'node:assert/strict'
import test from 'node:test'
import { filterModules, workspaceNavigation } from '../src/layouts/navigation.js'
import { previews } from '../src/layouts/previewData.js'

test('module search only finds actions available in the current portal', () => {
  const { groups } = workspaceNavigation(['patients.read', 'patients.create', 'doctors.read'], ['Receptionist'], '/staff')
  assert.equal(filterModules(groups, '  ADD patient ')[0].items[0].path, '/staff/patients')
  assert.equal(filterModules(groups, 'Scheduling')[0].items.length, 2)
  assert.deepEqual(filterModules(groups, 'Add doctor'), [])
  assert.deepEqual(filterModules(groups, 'Billing'), [])
  assert.equal(filterModules(groups, ''), groups)
})

test('Super Admin can browse every example from the dashboard and directory', () => {
  const { destinations } = workspaceNavigation(['users.read'], ['Super Admin'])
  assert.equal(destinations[0].path, '/workspace')
  assert.equal(destinations[0].preview, undefined)
  assert.equal(destinations.length, 13)
  for (const item of destinations.slice(1)) {
    assert.equal(item.path, '/admin/' + item.preview)
    const [columns, ...rows] = previews[item.preview]
    assert.ok(rows.length && rows.every(row => row.length === columns.length))
  }
})

test('live permissions take precedence and samples stay in Super Admin navigation', () => {
  const admin = workspaceNavigation(['records.read'], ['Super Admin'])
  const records = admin.groups.find(group => group.title === 'Records & lab').items[0]
  assert.equal(records.preview, undefined)
  assert.equal(records.path, '/admin/medical-records')
  assert.equal(admin.groups.find(group => group.title === 'Administration').items[0].path, null)
  assert.deepEqual(workspaceNavigation([], ['Hospital Administrator']).destinations, [])
})

test('all implemented module groups stay visible without granting navigation', () => {
  const { groups, destinations } = workspaceNavigation([])
  assert.deepEqual(groups.map(group => group.title), [
    'Administration', 'Scheduling', 'Records & lab', 'Medication', 'Inpatient care', 'Theatre & emergency', 'Finance',
  ])
  assert.deepEqual(groups.flatMap(group => group.items.map(item => item.label)), [
    'Users and roles', 'Patients', 'Doctors', 'Appointments', 'Medical records', 'Laboratory',
    'Prescriptions', 'Pharmacy', 'Wards and admissions', 'Nursing roster', 'Operation theatre', 'Emergency cases', 'Billing and payments',
  ])
  assert.ok(groups.every(group => group.items.every(item => item.path === null)))
  assert.deepEqual(destinations, [])
})

test('eight groups distinguish permitted routes from samples', () => {
  const { groups, destinations } = workspaceNavigation(['users.read', 'reports.read', 'doctors.read'], ['Super Admin'])
  assert.equal(groups.length, 8)
  assert.equal(destinations.length, 14)
  assert.deepEqual(destinations.filter(item => !item.preview).map(item => item.path),
    ['/admin/reports', '/workspace', '/admin/doctors'])
})
