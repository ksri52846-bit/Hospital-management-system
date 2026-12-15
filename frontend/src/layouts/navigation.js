import {
  Ambulance, BedDouble, CalendarDays, ChartNoAxesCombined, ClipboardList, FileHeart, FlaskConical,
  HeartPulse, Pill, PillBottle, Receipt, ShieldCheck, Stethoscope, UsersRound,
} from 'lucide-react'

import { schedulingActions } from '../modules/scheduling/actions.js'

const createLabels = {
  ...Object.fromEntries(schedulingActions.map(({ resource, label }) => [resource, label])),
  users: 'Add user', records: 'Open encounter', 'lab-orders': 'Order a test',
  prescriptions: 'New prescription draft', medicines: 'Add medicine',
  wards: 'Add ward', nurses: 'Add nurse', surgeries: 'Schedule surgery',
  'emergency-cases': 'Register emergency case', bills: 'Create bill draft',
}

const modules = [
  { title: 'Administration', items: [
    { path: '/workspace', label: 'Users and roles', permission: 'users.read', Icon: ShieldCheck },
  ] },
  { title: 'Scheduling', items: [
    { path: '/patients', label: 'Patients', permission: 'patients.read', Icon: UsersRound },
    { path: '/doctors', label: 'Doctors', permission: 'doctors.read', Icon: Stethoscope },
    { path: '/appointments', label: 'Appointments', permission: 'appointments.read', Icon: CalendarDays },
  ] },
  { title: 'Records & lab', items: [
    { path: '/medical-records', label: 'Medical records', permission: 'records.read', Icon: FileHeart },
    { path: '/lab-orders', label: 'Laboratory', permission: 'lab-orders.read', Icon: FlaskConical },
  ] },
  { title: 'Medication', items: [
    { path: '/prescriptions', label: 'Prescriptions', permission: 'prescriptions.read', Icon: Pill },
    { path: '/medicines', label: 'Pharmacy', permission: 'medicines.read', Icon: PillBottle },
  ] },
  { title: 'Inpatient care', items: [
    { path: '/wards', label: 'Wards and admissions', permission: 'wards.read', Icon: BedDouble },
    { path: '/nurses', label: 'Nursing roster', permission: 'nurses.read', Icon: ClipboardList },
  ] },
  { title: 'Theatre & emergency', items: [
    { path: '/surgeries', label: 'Operation theatre', permission: 'surgeries.read', Icon: HeartPulse },
    { path: '/emergency-cases', label: 'Emergency cases', permission: 'emergency-cases.read', Icon: Ambulance },
  ] },
  { title: 'Finance', items: [
    { path: '/bills', label: 'Billing and payments', permission: 'bills.read', Icon: Receipt },
  ] },
]

export function filterModules(groups, search) {
  const query = search.trim().toLowerCase()
  if (!query) return groups
  return groups.map(({ title, items }) => ({
    title,
    items: items.filter(item => [title, item.label, item.createLabel].some(text => text?.toLowerCase().includes(query))),
  })).filter(group => group.items.length)
}

export function workspaceNavigation(permissions, roles = [], prefix = '/admin') {
  const canPreview = prefix === '/admin' && roles.includes('Super Admin')
  const groups = modules.map(({ title, items }) => ({
    title,
    items: items.map(({ path, label, permission, Icon }) => {
      const directory = path === '/workspace'
      const allowed = permissions.includes(permission)
      const destination = !directory ? prefix + path : path
      if (!allowed && canPreview && !directory) {
        return { label, Icon, path: '/admin' + path, preview: path.slice(1) }
      }
      const resource = permission.split('.')[0]
      const create = allowed && permissions.includes(resource + '.create') &&
        (resource !== 'lab-orders' || permissions.includes('lab-tests.read'))
      return { label, Icon, path: allowed ? destination : null, createLabel: create ? createLabels[resource] : undefined }
    }),
  }))
  const reportsAllowed = permissions.includes('reports.read')
  const reportingRole = roles.includes('Super Admin')
  if (reportsAllowed || reportingRole) {
    groups.unshift({ title: 'Insights', items: [{
      path: reportsAllowed ? prefix + '/reports' : null,
      label: 'Hospital reports', Icon: ChartNoAxesCombined,
    }] })
  }
  if (prefix !== '/admin') {
    const visible = groups.map(group => ({
      ...group, items: group.items.filter(item => item.path?.startsWith(prefix + '/')),
    })).filter(group => group.items.length)
    return { groups: visible, destinations: visible.flatMap(group => group.items) }
  }
  const destinations = groups.flatMap(group => group.items.filter(item => item.path))
  return { groups, destinations }
}
