import { useEffect, useState } from 'react'
import { ArrowRight, Eye, EyeOff, ShieldCheck, Stethoscope, UsersRound } from 'lucide-react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Brand } from '../../components/Brand.jsx'
import { useAuth } from '../../context/Auth.jsx'
import { useNotify } from '../../context/Notifications.jsx'
import { errorMessage, request } from '../../app/api.js'
import { destination, portals } from './portals.js'
import { readResetToken } from './recovery.js'

const titles = { login: 'Sign in', forgot: 'Reset your password', reset: 'Set a new password' }
const actions = { login: 'Sign in', forgot: 'Send reset link', reset: 'Update password' }
export function AuthPage({ mode }) {
  const [params] = useSearchParams()
  const selected = portals.find(portal => portal.id === params.get('portal'))
  const auth = useAuth()
  const notify = useNotify()
  const navigate = useNavigate()
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const visibleError = error ?? (mode === 'login' ? auth.startupError : '')
  const [token, setToken] = useState(() => mode === 'reset' ? readResetToken(location.hash) : null)
  const [confirmation, setConfirmation] = useState('')
  const invalidLink = mode === 'reset' && !token
  useEffect(() => {
    if (mode === 'reset' && location.hash) navigate('/reset-password', { replace: true })
  }, [mode, navigate])
  if (auth.loading) return <main className="loading" role="status">Loading CarePlus…</main>
  if (mode === 'login' && auth.user && !destination(auth.user)) {
    return <main className="auth-main">
      <section className="panel auth-card">
        <h1>Access denied</h1>
        <p role="alert">This account has no available portal.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" type="button" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await auth.logout() } catch (failure) { setError(errorMessage(failure)) } finally { setBusy(false) }
        }}>Sign out and switch account</button>
      </section>
    </main>
  }
  const choosing = auth.user && mode === 'login' && params.has('choose') && !selected
  if (auth.user && mode === 'login' && !choosing) {
    const path = destination(auth.user, selected?.id)
    return <Navigate to={path} replace />
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || invalidLink || confirmation) return
    const fields = new FormData(event.currentTarget)
    setError('')
    setUnavailable(false)
    setBusy(true)
    try {
      if (mode === 'login') {
        const remember = fields.has('remember')
        const session = await auth.login({ email: fields.get('email'), password: fields.get('password'), remember })
        if (remember && !session.remembered) notify('Signed in for this browser session.')
      } else {
        const forgot = mode === 'forgot'
        if (!forgot && fields.get('password') !== fields.get('confirmPassword')) {
          setError('Passwords must match.')
          return
        }
        const response = await request({
          method: 'POST', public: true, url: forgot ? '/auth/forgot-password' : '/auth/reset-password',
          data: forgot ? { email: fields.get('email') } : { token, newPassword: fields.get('password') },
        })
        setToken(null)
        setConfirmation(forgot ? response.data.message : 'Password saved. Sign in with your new password.')
      }
    } catch (failure) {
      const code = failure.response?.data?.error?.code
      setUnavailable(code === 'API_UNAVAILABLE')
      if (mode === 'reset' && code === 'INVALID_RESET') setToken(null)
      else if (mode === 'forgot' && code === 'RESET_DELIVERY_UNAVAILABLE') {
        setError('Password email is unavailable. No link was sent. Contact the person who manages this CarePlus installation.')
      } else setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return <main className="auth-layout">
    <aside className="auth-brand"><Brand />
      <div className="auth-intro"><h2>Hospital Management System</h2>
        <p>Access your clinical and administrative workspace.</p></div>
    </aside>
    <section className="auth-main"><div className="panel auth-card">
      <div className="access-label"><ShieldCheck size={18} aria-hidden="true" /> Account access</div>
      {choosing ? <h1>Choose a portal</h1> : <>
      <h1>{selected && mode === 'login' ? selected.label + ' portal sign in' : titles[mode]}</h1>
      {auth.expired && mode === 'login' && <p role="status">Your session ended. Sign in again to continue.</p>}
      {confirmation ? <p role="status">{confirmation}</p> : invalidLink ? <>
        <p className="error" role="alert">This password link is missing, invalid, expired or already used.</p>
        <Link className="back" to="/forgot-password">Request a new password link</Link>
      </> : <form onSubmit={submit} aria-busy={busy} aria-describedby={visibleError ? 'auth-error' : undefined}>
        {mode !== 'reset' && <label>Email address<input required name="email" type="email" autoComplete="username" maxLength={254} /></label>}
        {mode !== 'forgot' && <div className="field"><label htmlFor="auth-password">Password</label><div className="password">
          <input id="auth-password" required name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          <button className="quiet" type="button" onClick={() => setVisible(value => !value)} aria-controls="auth-password" aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
        </div></div>}
        {mode === 'login' && <div className="heading"><label className="check"><input name="remember" type="checkbox" />Remember me</label><Link to="/forgot-password">Forgot password?</Link></div>}
        {mode === 'reset' && <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required /></label>}
        {visibleError && <p id="auth-error" className="error" role="alert">{visibleError}</p>}
        {mode === 'login' && (unavailable || (error === null && auth.startupError)) &&
          <button type="button" className="secondary" onClick={() => location.reload()} disabled={busy}>Retry connection</button>}
        <button className="primary" disabled={busy}>{busy ? 'Submitting…' : actions[mode]} <ArrowRight size={16} aria-hidden="true" /></button>
      </form>}
      </>}
      {mode === 'login' && <div className="portal-divider">Portal selection</div>}
      {mode === 'login' && <nav className="portal-links portal-cards" aria-label="Portals">
        {portals.map(portal => <Link key={portal.id} className="secondary"
          aria-current={selected === portal ? 'true' : undefined}
          to={auth.user ? portal.home : '/login?portal=' + portal.id}>
          {portal.id === 'doctor' ? <Stethoscope size={19} aria-hidden="true" /> : <UsersRound size={19} aria-hidden="true" />}
          {portal.label}</Link>)}
        {(selected || choosing) && <Link to="/login">{choosing ? 'My dashboard' : 'Clear selection'}</Link>}
      </nav>}
      {mode !== 'login' && <div><Link className="back" to="/login" reloadDocument={mode === 'reset' && !!confirmation}>Back to Login</Link></div>}
    </div></section>
  </main>
}
