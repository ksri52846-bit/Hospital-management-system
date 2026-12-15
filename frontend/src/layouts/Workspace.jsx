import { useEffect, useRef, useState } from 'react'
import { LogOut, PanelsTopLeft, CircleUserRound } from 'lucide-react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Brand } from '../components/Brand.jsx'
import { ModuleIcon } from '../components/ModuleIcon.jsx'
import { useAuth } from '../context/Auth.jsx'
import { errorMessage } from '../app/api.js'
import { canEnter, dashboard, destination } from '../modules/authentication/portals.js'
import { workspaceNavigation } from './navigation.js'
import { Sidebar } from './Sidebar.jsx'
import { ModulePreview } from './ModulePreview.jsx'

export function Workspace({ portal }) {
  const home = portal?.home ?? dashboard
  const { user, loading, logout } = useAuth()
  const { pathname, search } = useLocation()
  const main = useRef(null)
  useEffect(() => {
    if (new URLSearchParams(search).get('action') !== 'add') return
    const target = main.current?.querySelector('[data-create]')
    if (!target) return
    if (target.tagName === 'DETAILS') target.open = true
    target.querySelector('input:not([type="hidden"]),select,textarea')?.focus()
  }, [pathname, search, user?.id])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (loading) return <main className="loading" role="status">Loading CarePlus…</main>
  if (!user) return <Navigate to={portal ? '/login?portal=' + portal.id : '/login'} replace />
  if (!canEnter(user, portal)) return <main className="auth-main">
    <section className="panel auth-card">
      <h1>Access denied</h1>
      <p role="alert">You’re signed in as {user.roles.join(', ')}. This account cannot access the {portal?.label ?? 'Admin'} portal.</p>
      {portal && <p>Sign in with an account assigned to {portal.roles.join(' or ')}.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="portal-links">
        <button type="button" className="primary" onClick={signOut} disabled={busy}>
          {busy ? 'Signing out…' : 'Sign out and switch account'}
        </button>
        {destination(user) && <Link className="secondary" to={destination(user)}>My dashboard</Link>}
      </div>
    </section>
  </main>
  const { groups, destinations } = workspaceNavigation(user.permissions, user.roles, portal && '/' + portal.id)
  const currentPath = pathname.replace(/\/$/, '')
  const current = destinations.find(link => link.path === currentPath)
  if (currentPath !== home && !current) {
    return <Navigate to={home} replace />
  }
  async function signOut() {
    setBusy(true)
    setError('')
    try { await logout() } catch (failure) { setError(errorMessage(failure)) } finally { setBusy(false) }
  }
  return <div className="workspace access-administration portal-admin">
    <a className="skip" href="#main">Skip to content</a>
    <Sidebar home={home} groups={groups} />
    <div className="work-area">
      <header className="heading topbar">
        <div className="workspace-title"><ModuleIcon item={current} /><div>
          <small>{portal?.label ?? 'Administration'}</small><strong>{current?.label ?? 'Dashboard'}</strong>
        </div></div>
        <Link className="portal-switch" to="/login?choose"><PanelsTopLeft size={17} aria-hidden="true" />Portals</Link>
        <div className="account"><CircleUserRound size={28} strokeWidth={1.5} aria-hidden="true" />
          <div>{user.email}<small>{user.roles.join(', ') || 'Staff account'}</small></div>
        <button type="button" className="quiet" aria-label="Sign out" onClick={signOut} disabled={busy}><LogOut size={18} /></button>
      </div></header>
      <main id="main" ref={main}>{error && <p className="error" role="alert">{error}</p>}
        {current?.preview ? <ModulePreview key={current.preview} item={current} /> :
          <Outlet key={user.id} context={groups} />}
      </main>
    </div>
  </div>
}
