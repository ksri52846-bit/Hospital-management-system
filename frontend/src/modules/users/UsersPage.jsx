import { useSearchParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { BadgeCheck, ChevronLeft, ChevronRight, Plus, Search, ShieldCheck, UserRoundX, UsersRound } from 'lucide-react'
import { errorMessage } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'
import { useNotify } from '../../context/Notifications.jsx'
import { listRoles, listUsers } from './api.js'
import { UserDialog } from './UserDialog.jsx'

const metrics = [
  ['Total users', UsersRound, 'total'], ['Active users', BadgeCheck, 'active'],
  ['Inactive users', UserRoundX, 'inactive'], ['Roles', ShieldCheck, 'roles'],
]
const outcomes = { create: 'Account added.', edit: 'Email updated.', permissions: 'Roles updated.', activate: 'Account activated.', deactivate: 'Account deactivated.' }
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const limit = 20

export function UsersPage() {
  const { user } = useAuth()
  const notify = useNotify()
  const can = permission => user.permissions.includes(permission)
  const canReadRoles = can('roles.read')
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState({ page: 1, search: '', status: 'all' })
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({ loading: true })
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState(null)
  const adding = can('users.create') && params.get('action') === 'add'
  const selection = adding ? { mode: 'create' } : dialog
  function select(value) {
    if (adding) setParams({}, { replace: true })
    setDialog(value)
  }
  const reload = () => setRevision(value => value + 1)
  function saved(mode, account) {
    const resumeActivation = mode === 'permissions' && selection?.resumeActivation && account.roles.length
    select(resumeActivation ? { mode: 'activate', account } : null)
    if (mode === 'create') {
      setSearch('')
      setFilters({ page: 1, search: '', status: 'all' })
    }
    notify(outcomes[mode])
    reload()
  }

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setState({ loading: true })
    Promise.all([
      listUsers({ ...filters, limit }, signal),
      listUsers({ limit: 1 }, signal),
      listUsers({ limit: 1, status: 'active' }, signal),
      listUsers({ limit: 1, status: 'inactive' }, signal),
      canReadRoles ? listRoles(signal) : Promise.resolve({ data: [] }),
    ]).then(([page, total, active, inactive, roles]) => {
      if (!signal.aborted) setState({ page, roles: roles.data, counts: {
        total: total.meta.total, active: active.meta.total, inactive: inactive.meta.total, roles: roles.data.length,
      } })
    }).catch(error => {
      if (!signal.aborted) setState({ error: errorMessage(error) })
    })
    return () => controller.abort()
  }, [filters, revision, canReadRoles])

  return <>
    <div className="heading page-heading"><div><h1>Users and roles</h1><p>Manage staff accounts and review access permissions.</p></div>
      {can('users.create') && <button type="button" className="primary" onClick={() => select({ mode: 'create' })}><Plus size={17} aria-hidden="true" />Add user</button>}
    </div>
    <div className="metrics">{metrics.filter(([, , key]) => key !== 'roles' || canReadRoles).map(([label, Icon, key]) =>
      <article className="panel metric" key={key}><span className="icon-tile"><Icon size={20} aria-hidden="true" /></span><div><h2>{label}</h2><strong>{state.counts?.[key] ?? '—'}</strong></div></article>)}
    </div>
    <section className="panel directory" aria-labelledby="directory-title">
      <div className="heading directory-heading"><h2 id="directory-title">User directory</h2>
        <form className="filters" onSubmit={event => { event.preventDefault(); setFilters({ ...filters, search, page: 1 }) }}>
          <label className="search"><span className="sr-only">Search email</span><Search size={16} aria-hidden="true" /><input type="search" placeholder="Search email" value={search} maxLength={254} onChange={event => setSearch(event.target.value)} /></label>
          <label><span className="sr-only">Account status</span><select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value, page: 1 })}>
            <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select></label><button className="secondary">Search</button>
        </form>
      </div>
      {state.loading && <p className="empty" role="status">Loading accounts…</p>}
      {state.error && <div className="empty"><p className="error" role="alert">{state.error}</p><button type="button" className="secondary" onClick={reload}>Retry</button></div>}
      {state.page && (state.page.data.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Staff accounts">
        <table><thead><tr><th scope="col">Account</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
          <tbody>{state.page.data.map(account => <tr key={account.id}>
            <th scope="row">{account.fullName && <div>{account.fullName}</div>}{account.email}</th><td>{account.roles.map(role => role.name).join(', ') || 'Unassigned'}</td>
            <td><span className={'badge ' + (account.active ? 'active' : '')}>{account.active ? 'Active' : account.pendingRegistration ? 'Pending approval' : 'Inactive'}</span></td>
            <td>{date.format(new Date(account.createdAt))}</td><td className="row-actions">
              <button type="button" className="quiet" onClick={() => select({ mode: 'permissions', account })}>Roles and permissions</button>
              {account.id !== user.id && can('users.update') && <button type="button" className="quiet" onClick={() => select({ mode: 'edit', account })}>Edit</button>}
              {account.id !== user.id && can(account.active ? 'users.deactivate' : 'users.activate') && <button type="button" className="quiet" onClick={() => select({ mode: account.active ? 'deactivate' : 'activate', account })}>{account.active ? 'Deactivate' : 'Activate'}</button>}
            </td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="empty">No accounts match these filters.</p>)}
      {state.page && <div className="heading pagination"><span>{state.page.meta.total} matching accounts</span><div className="filters">
        <button type="button" className="quiet" aria-label="Previous page" disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}><ChevronLeft size={18} /></button>
        <span>Page {filters.page}</span><button type="button" className="quiet" aria-label="Next page" disabled={filters.page * limit >= state.page.meta.total} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}><ChevronRight size={18} /></button>
      </div></div>}
    </section>
    {selection && <UserDialog key={selection.mode} selection={selection} roles={state.roles ?? []}
      canAssign={canReadRoles && can('roles.assign') && user.id !== selection.account?.id}
      assignBeforeActivation={() => select({ mode: 'permissions', account: selection.account, resumeActivation: true })}
      close={() => select(null)} saved={saved} />}
  </>
}
