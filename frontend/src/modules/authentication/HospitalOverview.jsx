import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Stethoscope, UsersRound } from 'lucide-react'
import { list } from '../scheduling/api.js'
import { trends } from '../reports/api.js'

const cards = [
  { resource: 'patients', title: 'Registered patients', Icon: UsersRound },
  { resource: 'doctors', title: 'Doctors', Icon: Stethoscope },
  { resource: 'appointments', title: 'Appointments today', Icon: CalendarDays },
]

async function load(resource, signal) {
  if (resource === 'reports') {
    const to = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
    const from = new Date(Date.parse(to) - 6 * 86400000).toISOString().slice(0, 10)
    const { data } = await trends({ from, to, groupBy: 'daily' }, signal)
    return data.series
  }
  const { data, meta } = await list(resource, { limit: resource === 'patients' ? 5 : 1 }, signal)
  return {
    counts: meta.counts,
    rows: resource === 'patients' ? data.map(({ id, fullName, archivedAt }) => ({ id, fullName, archivedAt })) : [],
  }
}

function useSummary(resource, enabled) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    load(resource, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ data })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ failed: true })
    })
    return () => controller.abort()
  }, [resource, enabled, attempt])
  const feedback = result?.failed
    ? <button className="quiet" onClick={() => { setResult(null); setAttempt(n => n + 1) }}>Retry {resource}</button>
    : <span role="status">Loading…</span>
  return { data: result?.data, feedback }
}

export function ActivityChart({ series }) {
  const fields = ['patients', 'appointments'].filter(field => series.some(day => Number.isFinite(day[field])))
  const peak = Math.max(0, ...series.flatMap(day => fields.map(field => day[field])))
  if (!peak) return <p role="status">No activity in your scope over the last seven days.</p>
  return <>
    <div className="activity-key">{fields.map(field => <span key={field} className={field}>
      {field === 'patients' ? 'Registrations' : 'Appointments'}
    </span>)}</div>
    <div className="activity-bars">{series.map(day => <div key={day.from}>
      <div className="day-bars">{fields.map(field => <div key={field} className={field}
        style={{ height: (100 * day[field] / peak) + '%' }}>
        <span><span className="sr-only">{day.from} {field} </span>{day[field]}</span>
      </div>)}</div>
      <small>{day.from.slice(8)}/{day.from.slice(5, 7)}</small>
    </div>)}</div>
  </>
}

export function HospitalOverview({ user, groups }) {
  const paths = groups.flatMap(group => group.items).filter(item => item.path && !item.preview)
  const path = resource => paths.find(item => item.path.endsWith('/' + resource))?.path
  const can = resource => user.permissions.includes(resource + '.read') && !!path(resource)
  const chart = can('reports') && user.roles.some(role => ['Super Admin', 'Hospital Administrator', 'Doctor'].includes(role))
  const patients = useSummary('patients', can('patients'))
  const summaries = {
    patients,
    doctors: useSummary('doctors', can('doctors')),
    appointments: useSummary('appointments', can('appointments')),
  }
  const report = useSummary('reports', chart)
  const visible = cards.filter(card => can(card.resource))
  if (!visible.length && !chart) return null
  return <section className="hospital-overview" aria-label="Hospital activity">
    <div className="hospital-totals">{visible.map(({ resource, title, Icon }) => {
      const { data, feedback } = summaries[resource]
      const counts = data?.counts
      return <article className="panel" key={resource}>
        <Icon size={21} aria-hidden="true" />
        <h2><Link to={path(resource)}>{title}</Link></h2>
        {!counts ? feedback : <div><strong>{resource === 'appointments' ? counts.today : counts.total}</strong>
          {resource === 'doctors' && <small>{counts.available} available</small>}
          {resource === 'appointments' && <small>{counts.upcoming} upcoming</small>}
        </div>}
      </article>
    })}</div>
    <div className="hospital-details">
      {chart && <article className="panel">
        <div className="heading"><h2>Last 7 days</h2><Link to={path('reports')}>View reports</Link></div>
        {report.data ? <ActivityChart series={report.data} /> : report.feedback}
      </article>}
      {can('patients') && <article className="panel">
        <div className="heading"><h2>Recent registrations</h2><Link to={path('patients')}>View patients</Link></div>
        {!patients.data ? patients.feedback : !patients.data.rows.length ? <p>No registrations available.</p>
          : <table aria-label="Recent registrations"><thead><tr><th scope="col">Patient name</th><th scope="col">Status</th></tr></thead>
            <tbody>{patients.data.rows.map(row => <tr key={row.id}>
              <th scope="row">{row.fullName}</th><td><span className={row.archivedAt ? 'badge' : 'badge active'}>
                {row.archivedAt ? 'Archived' : 'Active'}</span></td>
            </tr>)}</tbody></table>}
      </article>}
    </div>
  </section>
}
