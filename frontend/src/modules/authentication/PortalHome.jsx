import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useAuth } from '../../context/Auth.jsx'
import { CalendarDays, ChevronRight, LockKeyhole, Plus, Search } from 'lucide-react'
import { ModuleIcon } from '../../components/ModuleIcon.jsx'
import { filterModules } from '../../layouts/navigation.js'
import { HospitalOverview } from './HospitalOverview.jsx'

export function PortalDashboard({ title: portalTitle }) {
  const { user } = useAuth()
  const groups = useOutletContext()
  const [search, setSearch] = useState('')
  const visible = filterModules(groups, search)
  const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Asia/Kolkata' }).format(new Date())
  return <section className="portal-dashboard">
    <header className={portalTitle ? 'dashboard-heading' : 'dashboard-heading admin-banner'}>
      <small>Welcome to CarePlus</small>
      <h1>{portalTitle ?? 'Admin'} Dashboard</h1>
      <p><CalendarDays size={16} aria-hidden="true" />{date}</p>
    </header>
    <HospitalOverview key={[user.id, ...user.roles, ...user.permissions].join(':')} user={user} groups={groups} />
    <div className="module-tools">
      <h2>Hospital modules</h2>
      <label className="module-search">
        <Search size={18} aria-hidden="true" /><span className="sr-only">Find a module or action</span>
        <input type="search" placeholder="Find a module or action" value={search}
          onChange={event => setSearch(event.target.value)} />
      </label>
    </div>
    {search.trim() && <p role="status" className="module-results">{visible.length
      ? 'Matching modules (' + visible.reduce((total, group) => total + group.items.length, 0) + ')'
      : 'No matching modules. Try another name or clear the search.'}</p>}
    <nav className="module-grid" aria-label="Hospital modules">
      {visible.map(({ title, items }) => <section className="module-group-panel panel" key={title}>
        <h2>{title}</h2>
        {items.map(item => <div key={item.label} className="module-row">
          {item.path ? <Link className="module-open" to={item.path}>
            <ModuleIcon item={item} /><strong>{item.label}</strong>
            {item.preview && <span className="badge">Sample only</span>}
            {!item.createLabel && <ChevronRight className="module-arrow" size={16} aria-hidden="true" />}
          </Link> : <div className="module-open"><LockKeyhole size={18} aria-hidden="true" />
            <strong>{item.label} (restricted)</strong></div>}
          {item.createLabel && <Link className="module-add" to={item.path + '?action=add'}>
            <Plus size={16} aria-hidden="true" />{item.createLabel}
          </Link>}
        </div>)}
      </section>)}
    </nav>
    <section className="panel portal-profile" aria-labelledby="portal-profile-title">
      <h2 id="portal-profile-title">Your account</h2>
      <dl><dt>Email</dt><dd>{user.email}</dd><dt>Account status</dt><dd>Active</dd>
        <dt>Assigned roles</dt><dd>{user.roles.join(', ')}</dd></dl>
      <details><summary>Assigned permissions</summary>
        {user.permissions.length ? <ul>{user.permissions.map(permission => <li key={permission}>{permission}</li>)}</ul> : <p>No assigned permissions.</p>}
      </details>
    </section>
  </section>
}
