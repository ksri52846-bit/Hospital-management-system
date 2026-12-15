import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createServer } from 'vite'
import { portals } from '../src/modules/authentication/portals.js'

// Record Navigate destinations during static rendering, where effects do not run.
const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'portal-test-session',
    enforce: 'pre',
    transform(source, id) {
      if (id.endsWith('/context/Auth.jsx')) return 'export const state = {}; export const useAuth = () => state'
      if (id.endsWith('/AuthPage.jsx') || id.endsWith('/Workspace.jsx')) {
        return source.replaceAll('<Navigate to=', '<input type="hidden" value=').replaceAll(' replace />', ' readOnly />')
      }
    },
  }],
})
after(() => vite.close())
const { state } = await vite.ssrLoadModule('/src/context/Auth.jsx')
const { AuthPage } = await vite.ssrLoadModule('/src/modules/authentication/AuthPage.jsx')
const { Workspace } = await vite.ssrLoadModule('/src/layouts/Workspace.jsx')
const { PortalDashboard } = await vite.ssrLoadModule('/src/modules/authentication/PortalHome.jsx')
const { ActivityChart, HospitalOverview } = await vite.ssrLoadModule('/src/modules/authentication/HospitalOverview.jsx')
const { SchedulingPage, patientColumns } = await vite.ssrLoadModule('/src/modules/scheduling/SchedulingPage.jsx')
test('patient table and view use only the fields returned by scheduling', () => {
  const row = { patientNo: 'TEST', fullName: 'Synthetic', archivedAt: null }
  const labels = record => patientColumns(record).map(([, label]) => label)
  assert.deepEqual(labels(row), ['Patient ID', 'Patient name', 'Status'])
  assert.deepEqual(labels({ ...row, birthDate: null, gender: null, phone: null, registeredAt: null }),
    ['Patient ID', 'Patient name', 'Age', 'Gender', 'Contact number', 'Registration date', 'Status'])
})
const render = (path, child) => renderToStaticMarkup(h(MemoryRouter, { initialEntries: [path] }, child))
const login = h(AuthPage, { mode: 'login' })

test('dashboard summaries require live module access and exclude preview links', () => {
  const user = { roles: ['Super Admin'], permissions: ['patients.read', 'reports.read', 'doctors.read'] }
  const groups = [{ items: [{ path: '/admin/patients' }, { path: '/admin/doctors', preview: 'doctors' },
    { path: '/admin/appointments' }, { path: '/admin/reports' }] }]
  const html = render('/admin/dashboard', h(HospitalOverview, { user, groups }))
  assert.match(html, /Registered patients/)
  assert.match(html, /Recent registrations/)
  assert.match(html, /Last 7 days/)
  assert.doesNotMatch(html, /Doctors|Appointments today/)
  user.permissions = []
  assert.equal(render('/admin/dashboard', h(HospitalOverview, { user, groups })), '')
})

test('dashboard chart shows only returned metrics and distinguishes zero activity', () => {
  const day = { from: '2026-12-08', appointments: 4 }
  const chart = series => renderToStaticMarkup(h(ActivityChart, { series }))
  assert.match(chart([day]), /Appointments/)
  assert.doesNotMatch(chart([day]), /Registrations/)
  assert.match(chart([{ ...day, patients: 2 }]), /height:50%/)
  assert.match(chart([{ ...day, appointments: 0 }]), /No activity/)
})

test('retired portal links leave the common login available and allow switching accounts', () => {
  for (const role of ['Nurse', 'Patient']) {
    state.user = null
    const page = render('/login?portal=' + role.toLowerCase(), login)
    assert.match(page, /Email address/)
    assert.doesNotMatch(page, /portal=(patient|nurse)|aria-current="true"/)
    state.user = { roles: [role], permissions: [] }
    assert.match(render('/login?choose', login), /Sign out and switch account/)
    assert.doesNotMatch(render('/staff/dashboard', h(Workspace, { portal: portals[1] })), /My dashboard|Main navigation/)
  }
})

test('patients loads the directory immediately and appointment selection stays available', () => {
  state.user = { id: 'test', roles: ['Receptionist'], permissions: [
    'patients.read', 'patients.create', 'appointments.read', 'appointments.create',
  ] }
  const patients = render('/staff/patients', h(SchedulingPage, { resource: 'patients' }))
  assert.match(patients, /Add patient/)
  assert.match(patients, /Search by patient name or number/)
  assert.match(patients, /Loading patients/)
  assert.doesNotMatch(patients, /<table|Previous|Next|No matching records/)
  const booking = render('/staff/appointments?action=add', h(SchedulingPage, { resource: 'appointments' }))
  assert.match(booking, /Loading appointments/)
  assert.match(booking, /name="patientId"/)
})

for (const [resource, role, field] of [
  ['doctors', 'Hospital Administrator', 'registrationNo'],
  ['patients', 'Receptionist', 'fullName'],
  ['appointments', 'Receptionist', 'slotId'],
]) {
  test(resource + ' shortcut opens the permitted form and respects read-only access', () => {
    state.user = { id: 'test', roles: [role], permissions: [resource + '.read', resource + '.create'] }
    const routes = h(Routes, null, h(Route, { path: 'staff', element: h(Workspace, { portal: portals.find(p => p.id === 'staff') }) },
      h(Route, { path: 'dashboard', element: h(PortalDashboard, { title: 'Staff' }) }),
      h(Route, { path: resource, element: h(SchedulingPage, { resource }) })))
    const path = '/staff/' + resource + '?action=add'
    assert.ok(render('/staff/dashboard', routes).includes('href="' + path + '"'))
    assert.ok(render(path, routes).includes('name="' + field + '"'))
    assert.doesNotMatch(render('/staff/' + resource, routes), /<dialog/)
    state.user.permissions = [resource + '.read']
    assert.doesNotMatch(render('/staff/dashboard', routes), /action=add/)
    assert.doesNotMatch(render(path, routes), /<dialog/)
  })
}

for (const portal of portals) {
  test(portal.label + ' card, direct entry, login redirect and role guard', () => {
    state.user = null
    const signIn = '/login?portal=' + portal.id
    const workspace = h(Workspace, { portal })
    const card = path => new RegExp('href="' + path.replace('?', '[?]') +
      '"[^>]*><svg [^>]*aria-hidden="true"[^>]*>.*?</svg>' + portal.label + '</a>')
    assert.match(render('/login', login), card(signIn))
    assert.ok(render(portal.home, workspace).includes('value="' + signIn + '"'))
    assert.match(render(signIn, login), /aria-current="true"/)
    state.user = { roles: [portal.roles[0]], permissions: [], email: 'test@example.invalid' }
    assert.ok(render(signIn, login).includes('value="' + portal.home + '"'))
    assert.match(render('/login?choose', login), card(portal.home))
    assert.match(render(portal.home, workspace), /Sign out/)
    const routes = h(Routes, null, h(Route, { path: portal.id, element: workspace },
      h(Route, { path: 'dashboard', element: h(PortalDashboard, { title: portal.label }) })))
    const page = render(portal.home, routes)
    assert.ok(page.includes('<h1>' + portal.label + ' Dashboard</h1>'))
    assert.match(page, /Your account/)
    state.user.roles = [portal.id === 'doctor' ? 'Patient' : 'Doctor']
    const blocked = render(portal.home, routes)
    assert.match(blocked, /Access denied/)
    assert.doesNotMatch(blocked, /Your account/)
    state.user.roles = ['Super Admin']
    const denied = render(portal.home, workspace)
    assert.match(denied, /Sign out and switch account/)
    assert.match(denied, /href="\/admin\/dashboard"/)
    assert.doesNotMatch(denied, /Main navigation/)
    state.user = null
    assert.ok(render(portal.home, workspace).includes('value="' + signIn + '"'))
  })
}

test('dashboard shortcuts open operational forms and keep clinical creation with doctors', async () => {
  const entries = [
    ['workspace', 'users', 'users/UsersPage', 'UsersPage', 'Add staff account'],
    ['patients', 'patients', 'scheduling/SchedulingPage', 'SchedulingPage', 'Full name'],
    ['doctors', 'doctors', 'scheduling/SchedulingPage', 'SchedulingPage', 'Find account by email'],
    ['appointments', 'appointments', 'scheduling/SchedulingPage', 'SchedulingPage', 'Available slot'],
    ['wards', 'wards', 'ward-nursing/WardNursingPage', 'WardNursingPage', 'Add ward'],
    ['nurses', 'nurses', 'ward-nursing/WardNursingPage', 'WardNursingPage', 'Find account by email'],
    ['medicines', 'medicines', 'pharmacy/PharmacyPage', 'PharmacyPage', 'Add medicine'],
    ['bills', 'bills', 'billing/BillingPage', 'BillingPage', 'New draft'],
    ['surgeries', 'surgeries', 'theatre-emergency/TheatreEmergencyPage', 'TheatreEmergencyPage', 'Schedule a surgery'],
    ['emergency-cases', 'emergency-cases', 'theatre-emergency/TheatreEmergencyPage', 'TheatreEmergencyPage', 'Register an emergency case'],
    ['medical-records', 'records', 'clinical/ClinicalPage', 'ClinicalPage', 'Open encounter'],
    ['lab-orders', 'lab-orders', 'clinical/ClinicalPage', 'ClinicalPage', 'Order a test'],
    ['prescriptions', 'prescriptions', 'pharmacy/PharmacyPage', 'PharmacyPage', 'New prescription'],
  ]
  for (const [slug, grant, file, component, text] of entries) {
    const clinical = ['records', 'lab-orders', 'prescriptions'].includes(grant)
    const portal = clinical ? portals.find(item => item.id === 'doctor') : undefined
    const prefix = clinical ? '/doctor' : '/admin'
    const path = slug === 'workspace' ? '/workspace' : prefix + '/' + slug
    const Page = (await vite.ssrLoadModule('/src/modules/' + file + '.jsx'))[component]
    state.user = { id: 'synthetic', roles: [clinical ? 'Doctor' : 'Super Admin'], permissions: [
      grant + '.read', grant + '.create', ...(clinical ? ['lab-tests.read'] : ['users.read']),
    ] }
    const routes = h(Routes, null, h(Route, { element: h(Workspace, { portal }) },
      h(Route, { path: prefix + '/dashboard', element: h(PortalDashboard) }),
      h(Route, { path, element: h(Page, { resource: slug, records: grant === 'records' }) })))
    assert.ok(render(prefix + '/dashboard', routes).includes('href="' + path + '?action=add"'), slug)
    assert.ok(render(path + '?action=add', routes).includes(text), slug)
    state.user = { ...state.user, roles: ['Super Admin'], permissions: [] }
    assert.doesNotMatch(render('/admin/dashboard', h(Routes, null, h(Route, { element: h(Workspace) },
      h(Route, { path: '/admin/dashboard', element: h(PortalDashboard) })))), /action=add/)
  }
})
