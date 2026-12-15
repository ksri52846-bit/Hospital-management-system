import { adminEmail } from '../src/modules/authentication/development-recovery.js'
import { password } from '../src/modules/authentication/credentials.js'

// This one-off approval covers only the original pending development Doctor.
export const doctorId = 'e8b7fdbc-f480-44f7-bd62-03a71bfa6975'
export class ActivationError extends Error {}

export function checkDevelopment(settings, localMode) {
  const db = URL.parse(settings.DATABASE_URL)
  if (settings.NODE_ENV !== 'development' || (localMode !== undefined && localMode !== 'development') ||
      !['postgres:', 'postgresql:'].includes(db?.protocol) || db.hostname !== '127.0.0.1' ||
      db.port !== '5432' || db.pathname !== '/careplus_dev' || db.search || db.hash ||
      !['localhost', '127.0.0.1'].includes(new URL(settings.CORS_ORIGIN).hostname)) {
    throw new ActivationError('Only the local careplus_dev installation with explicit NODE_ENV=development is allowed.')
  }
}

export async function activateDoctor({ api, verifySession, ask, minimum }) {
  const adminPassword = await ask('Current Super Admin password (hidden): ')
  const login = await api('/auth/login', { body: { email: adminEmail, password: adminPassword } })
  const { accessToken } = login.data
  const path = '/users/' + doctorId
  try {
    const admin = await verifySession(accessToken)
    if (admin.email !== adminEmail || !admin.roles.includes('Super Admin') ||
        !admin.permissions.includes('users.activate') || !admin.permissions.includes('users.read')) {
      throw new ActivationError('An authorized Super Admin is required.')
    }
    const { data: target } = await api(path, { accessToken })
    if (target.id !== doctorId || target.active !== false || !target.pendingRegistration ||
        target.roles.length !== 1 || target.roles[0].name !== 'Doctor') {
      throw new ActivationError('The selected account is no longer a pending Doctor. No activation attempted.')
    }
    if (await ask('Verify Doctor ' + target.email + ' and type ACTIVATE (hidden): ') !== 'ACTIVATE') {
      throw new ActivationError('Activation cancelled.')
    }
    const newPassword = await ask('New Doctor password (hidden, minimum ' + minimum + ' characters): ')
    if (newPassword === adminPassword || !password.safeParse(newPassword).success || [...newPassword].length < minimum) {
      throw new ActivationError('Use a distinct Doctor password meeting the minimum and 72-byte limit.')
    }
    if (newPassword !== await ask('Confirm Doctor password (hidden): ')) {
      throw new ActivationError('Passwords did not match.')
    }
    const { data } = await api(path + '/actions', {
      accessToken, body: { action: 'activate', version: target.version, newPassword },
    })
    if (data.id !== doctorId || !data.active || data.pendingRegistration) {
      throw new ActivationError('Activation could not be confirmed. Check Users and roles.')
    }
  } finally {
    await api('/auth/logout', { cookie: login.cookie, body: {} }).catch(() => {
      console.error('Could not confirm sign-out of the temporary administrator session.')
    })
  }
}
