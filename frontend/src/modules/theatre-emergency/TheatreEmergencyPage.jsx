import { useEffect, useState } from 'react'
import { errorMessage } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'
import { list, save } from './api.js'
import { PatientChoice } from '../scheduling/PatientChoice.jsx'
import { StaffChoice } from './StaffChoice.jsx'
import { EmergencyControls, EmergencyIntake, emergencyStatuses } from './EmergencyControls.jsx'
import './theatre-emergency.css'

const statuses = ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled']
const labels = { confirm: 'Confirm surgery', start: 'Mark in progress', complete: 'Complete surgery', cancel: 'Cancel surgery' }
const transitions = { scheduled: ['confirm', 'cancel'], confirmed: ['start', 'cancel'], in_progress: ['complete'] }
const format = status => status.replaceAll('_', ' ')
const displayDate = value => new Date(value).toLocaleString()

function localDate(value) {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function ScheduleForm({ record, theatres, onSubmit, busy }) {
  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    fields.startsAt = new Date(fields.startsAt).toISOString()
    fields.endsAt = new Date(fields.endsAt).toISOString()
    onSubmit(record ? 'surgeries/' + record.id : 'surgeries',
      record ? { ...fields, version: record.version } : fields, record ? 'PATCH' : 'POST')
  }
  return <form className="stack" onSubmit={submit}>
    {!record && <PatientChoice />}
    <label>Procedure<input name="procedureName" maxLength={160} required defaultValue={record?.procedureName} /></label>
    <label>Theatre<select name="theatreId" required defaultValue={record?.theatreId ?? ''}>
      <option value="">Select a theatre</option>
      {theatres.filter(theatre => theatre.active).map(theatre => <option key={theatre.id} value={theatre.id}>{theatre.name}</option>)}
    </select></label>
    {!theatres.some(theatre => theatre.active) && <p role="status">An active theatre is required before a surgery can be scheduled.</p>}
    <StaffChoice initialDoctor={record?.doctorId} />
    <label>Starts (local time)<input type="datetime-local" name="startsAt" required defaultValue={record && localDate(record.startsAt)} /></label>
    <label>Ends (local time)<input type="datetime-local" name="endsAt" required defaultValue={record && localDate(record.endsAt)} /></label>
    <button disabled={busy}>{record ? 'Save schedule' : 'Schedule surgery'}</button>
  </form>
}

function SurgeryControls({ row, can, theatres, submit, busy }) {
  const [operation, setOperation] = useState('')
  const actions = (transitions[row.status] ?? []).filter(action => can('surgeries.' + action))
  const edit = row.status === 'scheduled' && can('surgeries.update')
  const team = row.status === 'scheduled' && can('surgeries.staff')
  if (!edit && !team && !actions.length) return null
  return <section className="stack" aria-label="Surgery controls">
    <label>Action<select value={operation} onChange={event => setOperation(event.target.value)}>
      <option value="">Select an action</option>
      {edit && <option value="edit">Edit schedule</option>}
      {team && <option value="staff">Assign a team member</option>}
      {actions.map(action => <option key={action} value={action}>{labels[action]}</option>)}
    </select></label>
    {operation === 'edit' && <ScheduleForm record={row} theatres={theatres} onSubmit={submit} busy={busy} />}
    {operation === 'staff' && <form className="stack" onSubmit={event => {
      event.preventDefault()
      submit('surgeries/' + row.id + '/staff', { userId: new FormData(event.currentTarget).get('userId') })
    }}>
      <StaffChoice team />
      <button disabled={busy}>Assign team member</button>
    </form>}
    {actions.includes(operation) && <form className="stack" onSubmit={event => {
      event.preventDefault()
      const reason = new FormData(event.currentTarget).get('reason')
      submit('surgeries/' + row.id + '/actions', { action: operation, version: row.version, ...(reason ? { reason } : {}) })
    }}>
      {operation === 'cancel' && <label>Cancellation reason<input name="reason" required maxLength={160} /></label>}
      <button disabled={busy}>{labels[operation]}</button>
    </form>}
  </section>
}

export function TheatreEmergencyPage({ resource }) {
  const { user } = useAuth()
  const can = permission => user.permissions.includes(permission)
  const permitted = can(resource + '.read')
  const surgery = resource === 'surgeries'
  const create = can(resource + '.create')
  const directory = surgery && (create || can('surgeries.update'))
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const [theatres, setTheatres] = useState([])
  const [loadError, setLoadError] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!permitted) return
    const controller = new AbortController()
    setResult(null)
    setLoadError('')
    Promise.all([
      list(resource, { page, status, search }, controller.signal),
      directory ? list('theatres', undefined, controller.signal) : { data: [] },
    ]).then(([response, theatreList]) => {
      if (controller.signal.aborted) return
      setResult(response)
      setTheatres(theatreList.data)
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error))
    })
    return () => controller.abort()
  }, [directory, page, permitted, resource, revision, search, status])

  async function submit(path, data, method) {
    setBusy(true)
    setFeedback(null)
    try {
      await save(path, data, method)
      if (path === resource) {
        setSearch('')
        setStatus('all')
        setPage(1)
      }
      setFeedback({ message: 'Saved successfully.' })
      setRevision(value => value + 1)
    } catch (error) {
      setFeedback({ error: true, message: errorMessage(error) })
      if (error.response?.status === 409) setRevision(value => value + 1)
    } finally {
      setBusy(false)
    }
  }

  if (!permitted) return <p role="alert">You do not have access to this workspace.</p>
  return <div className="theatre-emergency stack">
    <h1>{surgery ? 'Operation theatre' : 'Emergency cases'}</h1>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {result && <dl className="panel theatre-emergency-summary">{Object.entries(result.meta.summary).map(([label, value]) =>
      <div key={label}><dt>{label[0].toUpperCase() + label.slice(1)}</dt><dd>{value}</dd></div>)}</dl>}
    {create && <details data-create="" className="panel">
      <summary>{surgery ? 'Schedule a surgery' : 'Register an emergency case'}</summary>
      {surgery ? <ScheduleForm theatres={theatres} onSubmit={submit} busy={busy} /> :
        <EmergencyIntake submit={submit} busy={busy} />}
    </details>}
    <form className="stack" onSubmit={event => {
      event.preventDefault()
      setPage(1)
      setSearch(new FormData(event.currentTarget).get('search').trim())
    }}>
      <label key={search}>{surgery ? 'Search procedure' : 'Search case ID'}<input name="search" defaultValue={search} maxLength={160} /></label>
      <button>Search</button>
      <label>Status<select value={status} onChange={event => { setPage(1); setStatus(event.target.value) }}>
        <option value="all">All</option>
        {(surgery ? statuses : emergencyStatuses).map(value => <option key={value} value={value}>{format(value)}</option>)}
      </select></label>
    </form>
    {loadError && <div role="alert"><p>{loadError}</p><button onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
    {!result && !loadError && <p role="status">Loading records…</p>}
    {result?.data.length === 0 && <p>No matching records.</p>}
    {result?.data.map(row => <article className="panel stack" key={row.id}>
      <h2>{surgery ? row.procedureName : 'Emergency case'}</h2>
      {!surgery && <p>Case ID {row.id}</p>}
      <p>Status {format(row.status)}</p>
      {surgery ? <>
        <p>{row.theatre} · {displayDate(row.startsAt)} – {displayDate(row.endsAt)}</p>
        <SurgeryControls key={row.version} row={row} can={can} theatres={theatres} submit={submit} busy={busy} />
      </> : <>
        <p>Arrival {displayDate(row.arrivalAt)}</p>
        {row.patientNumber && <p>Patient number {row.patientNumber}</p>}
        {row.temporaryIdentifier && <p>Temporary patient identifier {row.temporaryIdentifier}</p>}
        {row.acuity && <p>Acuity level {row.acuity}</p>}
        {row.admissionId && <p>Ward admission {row.admissionId}</p>}
        <EmergencyControls key={row.version} row={row} can={can} submit={submit} busy={busy} />
      </>}
    </article>)}
    {result && result.meta.total > result.meta.limit && <nav aria-label="Record pages">
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span> Page {page} </span>
      <button disabled={page * result.meta.limit >= result.meta.total} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
  </div>
}
