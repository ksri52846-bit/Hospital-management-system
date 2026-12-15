export const dashboard = '/admin/dashboard'
export const canEnterAdmin = user => !!user?.roles.includes('Super Admin')

export const portals = [
  { id: 'doctor', label: 'Doctor', roles: ['Doctor'] },
  { id: 'staff', label: 'Staff', roles: ['Hospital Administrator', 'Receptionist', 'Laboratory Technician', 'Pharmacist', 'Billing Staff'] },
].map(portal => ({ ...portal, home: '/' + portal.id + '/dashboard' }))

export function canEnter(user, portal) {
  return portal ? portal.roles.some(role => user.roles.includes(role)) : canEnterAdmin(user)
}

export function destination(user, selection) {
  const selected = portals.find(portal => portal.id === selection)
  if (selected) return selected.home
  if (canEnterAdmin(user)) return dashboard
  return portals.find(portal => canEnter(user, portal))?.home
}
