import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { useAuth } from '../../context/Auth.jsx'
import { errorMessage } from '../../app/api.js'
import { trends, download, capacity } from './api.js'
import { ReportCharts } from './ReportCharts.jsx'
import './reports.css'

function initialRange() {
  const to = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const from = new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0, 10)
  return { from, to, groupBy: 'daily' }
}

export function ReportsPage() {
  const { user } = useAuth()
  if (!user.permissions.includes('reports.read')) return <p role="alert">Report access is restricted.</p>
  return <Dashboard key={[user.id, ...user.roles, ...user.permissions].join(':')}
    showCapacity={user.roles.some(role => ['Hospital Administrator', 'Super Admin'].includes(role)) &&
      ['wards.read', 'doctors.read'].every(permission => user.permissions.includes(permission))}
    canExport={user.roles.includes('Hospital Administrator') && user.permissions.includes('reports.export')}
    hospital={user.roles.includes('Hospital Administrator')} />
}

export function ReportStatus({ error, loading, retry }) {
  if (error) return <div role="alert" className="error">{error} <button className="secondary"
    onClick={retry}>Retry report</button></div>
  return loading ? <p role="status">Loading hospital report…</p> : null
}

export function CapacityCards({ counts }) {
  return <div className="report-cards" aria-label="Current capacity" role="group">
    <section className="panel"><h2>Doctors now</h2><strong>{counts.doctors}</strong></section>
    <section className="panel"><h2>Total beds now</h2><strong>{counts.beds}</strong></section>
    <section className="panel"><h2>Available beds now</h2><strong>{counts.available}</strong></section>
  </div>
}

export function Dashboard({ canExport, hospital, showCapacity }) {
  const [filters, setFilters] = useState(initialRange)
  const [counts, setCounts] = useState(null)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const pending = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    pending.current = controller
    if (showCapacity) {
      capacity(controller.signal).then(value => {
        if (!controller.signal.aborted) setCounts(value)
      }).catch(() => {
        if (!controller.signal.aborted) setCounts(false)
      })
    }
    trends(filters, controller.signal).then(({ data }) => {
      if (!controller.signal.aborted) setReport(data)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    })
    return () => controller.abort()
  }, [filters, showCapacity])

  function refresh(next) {
    pending.current?.abort()
    setReport(null)
    setCounts(null)
    setNotice('')
    setError('')
    setFilters({ ...next })
  }

  async function exportReport() {
    if (!window.confirm('Download daily totals and specialty counts for ' + filters.from + ' to ' + filters.to + '?')) return
    setExporting(true)
    setError('')
    setNotice('')
    try {
      await download(filters, pending.current.signal)
      setNotice('CSV download requested.')
    } catch (failure) {
      if ([401, 403].includes(failure.response?.status)) setReport(null)
      setError(errorMessage(failure))
    } finally {
      setExporting(false)
    }
  }

  return <section className="reports">
    <header><h1>Hospital dashboard</h1>
      <p>{hospital ? 'Hospital-wide results' : 'Results limited to your reporting scope'} · Asia/Kolkata</p>
    </header>
    <form className="panel report-filters" onSubmit={event => {
      event.preventDefault()
      refresh(Object.fromEntries(new FormData(event.currentTarget)))
    }} onChange={() => { setNotice('Apply the filters to update this report.') }}>
      <label>From<input name="from" type="date" defaultValue={filters.from} required /></label>
      <label>Through<input name="to" type="date" defaultValue={filters.to} required /></label>
      <label>Group by<select name="groupBy" defaultValue={filters.groupBy}>
        <option value="daily">Day</option><option value="weekly">Week</option><option value="monthly">Month</option>
      </select></label>
      <button className="primary" disabled={exporting}><RefreshCw size={16} aria-hidden="true" /> Apply filters</button>
      <small>Up to 365 days, including both dates.</small>
    </form>
    {notice && <p role="status">{notice}</p>}
    <ReportStatus error={error} loading={!report} retry={() => refresh(filters)} />
    {report && <>
      <div className="report-range"><strong>{filters.from} — {filters.to} · {filters.groupBy}</strong>
        {canExport && <button type="button" className="secondary" disabled={exporting} onClick={exportReport}>
          <Download size={16} aria-hidden="true" /> {exporting ? 'Preparing CSV…' : 'Export daily CSV'}
        </button>}
      </div>
      <ReportCharts report={report} />
      {showCapacity && (counts ? <CapacityCards counts={counts} /> :
        <ReportStatus loading={counts === null} error={counts === false && 'Current capacity unavailable.'}
          retry={() => refresh(filters)} />)}
    </>}
  </section>
}
