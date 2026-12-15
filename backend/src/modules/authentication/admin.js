export const adminEmail = 'admin@careplus.example'

export function isAdmin(identity) {
  return identity?.email === adminEmail && identity.roles.includes('Super Admin')
}

const portalRoles = ['Doctor', 'Nurse', 'Patient', 'Hospital Administrator', 'Receptionist',
  'Laboratory Technician', 'Pharmacist', 'Billing Staff']

export function canSignIn(identity) {
  if (!identity) return false
  if (identity.roles.includes('Super Admin') || identity.email === adminEmail) return isAdmin(identity)
  return identity.roles.some(role => portalRoles.includes(role))
}
