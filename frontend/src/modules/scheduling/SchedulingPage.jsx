import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { errorMessage } from '../../app/api.js'
import { Dialog } from '../../components/Dialog.jsx'
import { useAuth } from '../../context/Auth.jsx'
import { list, save, slots } from './api.js'
import { PatientChoice } from './PatientChoice.jsx'
import { schedulingActions } from './actions.js'
import { StaffAccountChoice } from '../users/StaffAccountChoice.jsx'

const labels = { patients: 'Patients', doctors: 'Doctors', appointments: 'Appointments' }
const addLabel = resource => schedulingActions.find(action => action.resource === resource).label
const editLabels = { patients: 'Edit patient', doctors: 'Edit doctor' }
const addedLabels = { patients: 'Patient added.', doctors: 'Doctor added.', appointments: 'Appointment added.' }
const counts = { total: 'Total', available: 'Available', onLeave: 'On leave', today: 'Today', upcoming: 'Upcoming', completed: 'Completed' }
const actionLabels = { reschedule: 'Reschedule', cancel: 'Cancel appointment', check_in: 'Check in', complete: 'Complete', deactivate: 'Deactivate' }
const statuses = {
  patients: ['active', 'archived'], doctors: ['available', 'on_leave', 'inactive'],
  appointments: ['booked', 'checked_in', 'completed', 'cancelled'],
}
const display = value => value.replaceAll('_', ' ')
const formatDate = value => new Date(value).toLocaleString()

function BookingFields({ initialDoctor, needsPatient, refresh }) {
  const [doctors, setDoctors] = useState(null)
  const [doctorId, setDoctorId] = useState(initialDoctor ?? '')
  const [availability, setAvailability] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    list('doctors', { status: 'available', limit: 100 }, controller.signal)
      .then(result => setDoctors(result.data))
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!doctorId) return
    const controller = new AbortController()
    slots(doctorId, controller.signal)
      .then(result => setAvailability({ doctorId, refresh, data: result.data }))
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [doctorId, refresh])
  const options = availability?.doctorId === doctorId && availability.refresh === refresh ? availability.data : null
  return <>
    {needsPatient && <PatientChoice />}
    <label className="field">Doctor<select value={doctorId} onChange={event => { setDoctorId(event.target.value); setError('') }} required>
      <option value="">{!doctors ? (error ? 'Doctors unavailable' : 'Loading doctors') : doctors.length ? 'Select a doctor' : 'No available doctors'}</option>
      {doctors?.map(doctor => <option key={doctor.id} value={doctor.id}>{doctor.specialty} · {doctor.registrationNo}</option>)}
    </select></label>
    {doctors?.length === 0 && <p role="status">Booking requires an available doctor. Ask a Hospital Administrator to set up a doctor profile and publish a future slot.</p>}
    <label className="field">Available slot<select key={doctorId + refresh} name="slotId" required>
      <option value="">{!doctorId ? 'Select a doctor first' : !options ? 'Loading slots' : options.length ? 'Select a slot' : 'No available slots'}</option>
      {options?.map(slot => <option key={slot.id} value={slot.id}>{formatDate(slot.startsAt)}</option>)}
    </select></label>
    {options?.length === 0 && <p role="status">Choose another doctor or ask a Hospital Administrator to publish a future slot.</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>
}

function SlotSchedule({ doctor, close }) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    slots(doctor.id, controller.signal)
      .then(response => setResult({ data: response.data }))
      .catch(error => { if (!controller.signal.aborted) setResult({ error: errorMessage(error) }) })
    return () => controller.abort()
  }, [doctor.id])
  return <Dialog title={'Available slots · ' + doctor.specialty} close={close}>
    {!result && <p role="status">Loading slots…</p>}
    {result?.error && <p className="error" role="alert">{result.error}</p>}
    {result?.data?.length === 0 && <p>No upcoming slots are available.</p>}
    {!!result?.data?.length && <ul>{result.data.map(slot =>
      <li key={slot.id}>{formatDate(slot.startsAt)} – {formatDate(slot.endsAt)}</li>)}</ul>}
  </Dialog>
}

function Editor({ resource, mode, row, close, saved }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const edit = mode === 'edit'
  const create = mode === 'create'
  const booking = resource === 'appointments' && (create || mode === 'reschedule')
  const title = create ? addLabel(resource) : edit ? editLabels[resource] : actionLabels[mode] ?? 'Publish slot'
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    const payload = Object.fromEntries(new FormData(event.currentTarget))
    const path = create ? resource : resource + '/' + row.id
    if (edit || (!create && mode !== 'publish')) payload.version = row.version
    if (resource === 'patients' && 'birthDate' in payload) {
      payload.birthDate ||= null
      payload.gender ||= null
      if (create && !payload.phone) delete payload.phone
    }
    try {
      if (mode === 'publish') {
        payload.startsAt = new Date(payload.startsAt).toISOString()
        payload.endsAt = new Date(payload.endsAt).toISOString()
      }
      if (create) {
        const result = await save(path, 'POST', payload)
        saved(result.data.id)
        return
      }
      if (edit) await save(path, 'PATCH', payload)
      else if (mode === 'publish') await save(path + '/slots', 'POST', payload)
      else await save(path + '/actions', 'POST', { ...payload, action: mode })
      saved()
    } catch (failure) {
      if (failure.response?.data?.error?.code === 'SLOT_UNAVAILABLE' && booking) setRefresh(value => value + 1)
      const stale = failure.response?.status === 409 && !booking && mode !== 'publish'
      setError(stale ? errorMessage(failure) + ' Close this form and reload the list before retrying.' : errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return <Dialog title={title} close={() => { if (!busy) close() }}>
    <form onSubmit={submit}>
      {resource === 'patients' && <><label className="field">Full name<input name="fullName" defaultValue={row?.fullName} required maxLength={160} /></label>
        <label className="field">Birth date<input name="birthDate" type="date" defaultValue={row?.birthDate ?? ''} /></label>
        <label className="field">Gender<input name="gender" defaultValue={row?.gender ?? ''} maxLength={160} /></label>
        {create && <label className="field">Phone<input name="phone" type="tel" maxLength={24} /></label>}</>}
      {resource === 'doctors' && (create || edit) && <>
        {create && <><StaffAccountChoice role="Doctor" />
          <label className="field">Registration number<input name="registrationNo" required maxLength={160} /></label></>}
        <label className="field">Specialty<input name="specialty" defaultValue={row?.specialty} required maxLength={160} /></label>
        {edit && row.availability !== 'inactive' && <label className="field">Availability<select name="availability" defaultValue={row.availability}>
          <option value="available">Available</option><option value="on_leave">On leave</option>
        </select></label>}
      </>}
      {mode === 'publish' && <><label className="field">Starts at (local time)<input type="datetime-local" name="startsAt" required /></label>
        <label className="field">Ends at (local time)<input type="datetime-local" name="endsAt" required /></label></>}
      {booking && <BookingFields initialDoctor={row?.doctorId} needsPatient={create} refresh={refresh} />}
      {(mode === 'cancel' || mode === 'deactivate') && <label className="field">Reason<select name="reason" required>
        <option value="">Select a reason</option><option value="patient_request">Patient request</option>
        <option value="scheduling_conflict">Scheduling conflict</option><option value="other">Other</option>
      </select></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={busy} className="primary">{busy ? 'Saving…' : title}</button>
    </form>
  </Dialog>
}

function rowActions(resource, row, can) {
  if (resource === 'patients') return [
    ['view', 'View'],
    ...(!row.archivedAt && can('update') ? [['edit', 'Edit demographics']] : []),
  ]
  if (resource === 'doctors') return [
    ['schedule', 'View slots'],
    ...(can('update') ? [['edit', 'Edit profile']] : []),
    ...(row.availability === 'available' && can('slots.publish') ? [['publish', 'Publish slot']] : []),
    ...(row.availability !== 'inactive' && can('deactivate') ? [['deactivate', 'Deactivate']] : []),
  ]
  const allowed = row.status === 'booked' ? ['reschedule', 'cancel', 'check_in'] : row.status === 'checked_in' ? ['complete'] : []
  return allowed.filter(can).map(action => [action, actionLabels[action]])
}

const hospitalDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' })
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })

function patientAge(birthDate) {
  if (!birthDate) return null
  const today = calendar.format(new Date())
  return Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - Number(today.slice(5) < birthDate.slice(5))
}

const patientFields = [
  ['patientNo', 'Patient ID'], ['fullName', 'Patient name'], ['birthDate', 'Age', patientAge],
  ['gender', 'Gender'], ['bloodGroup', 'Blood group'], ['phone', 'Contact number'],
  ['registeredAt', 'Registration date', value => hospitalDate.format(new Date(value))],
  ['archivedAt', 'Status', value => <span className={value ? 'badge' : 'badge active'}>{value ? 'Archived' : 'Active'}</span>],
]

export function patientColumns(row) {
  return patientFields.filter(([field]) => Object.hasOwn(row, field))
}

function patientValue(row, [field, , format]) {
  const value = row[field]
  if (field !== 'archivedAt' && !value) return '—'
  return format ? format(value) : value
}

function rowValues(resource, row, fields) {
  if (resource === 'patients') return fields.map(field => patientValue(row, field))
  if (resource === 'doctors') return [row.registrationNo, row.doctorName, row.specialty,
    <span className={row.availability === 'available' ? 'badge active' : 'badge'}>{display(row.availability)}</span>]
  return [row.patientName ?? '—', row.specialty, formatDate(row.startsAt), display(row.status)]
}

const columns = {
  doctors: ['Registration', 'Doctor name', 'Specialty / department', 'Availability'],
  appointments: ['Patient', 'Specialty', 'Start', 'Status'],
}

export function SchedulingPage({ resource }) {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const can = action => user.permissions.includes(resource + '.' + action)
  const readable = can('read')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const [edit, setEdit] = useState(null)
  const [notice, setNotice] = useState('')
  const [createdId, setCreatedId] = useState(null)
  const adding = can('create') && params.get('action') === 'add'
  const requestKey = JSON.stringify([resource, user.id, page, search, status, revision])
  useEffect(() => {
    if (!readable) return
    const controller = new AbortController()
    list(resource, { page, search, status, limit: resource === 'doctors' ? 50 : 20 }, controller.signal)
      .then(data => setResult({ key: requestKey, data }))
      .catch(error => { if (!controller.signal.aborted) setResult({ key: requestKey, error: errorMessage(error) }) })
    return () => controller.abort()
  }, [resource, readable, requestKey, page, search, status])
  if (!readable) return <section className="panel empty"><h1>{labels[resource]}</h1><p>You do not have access to this directory.</p></section>
  const current = result?.key === requestKey ? result : null
  const data = current?.data
  const fields = resource === 'patients' ? patientColumns(data?.data[0] ?? {}) : null
  const headers = fields ? fields.map(([, label]) => label) : columns[resource]
  function closeEditor() {
    setEdit(null)
    if (adding) {
      const next = new URLSearchParams(params)
      next.delete('action')
      setParams(next, { replace: true })
    }
  }
  function saved(id) {
    closeEditor()
    if (id) {
      setSearch('')
      setStatus('all')
      setPage(1)
    }
    setCreatedId(id ?? null)
    setNotice(id ? addedLabels[resource] : 'Changes saved.')
    setRevision(value => value + 1)
  }
  return <section className={resource}>
    <div className="heading"><h1>{labels[resource]}</h1>
      {can('create') && <button className="primary" onClick={() => setParams({ action: 'add' }, { replace: true })}>{addLabel(resource)}</button>}</div>
    {notice && <p role="status">{notice}</p>}
    {data && <div className="heading panel toolbar" aria-label="Summary">{Object.entries(data.meta.counts).map(([name, value]) =>
      <span key={name}>{counts[name]} <strong>{value}</strong></span>)}</div>}
    <div className="panel">
      <div className="heading toolbar">
        <label>{resource === 'patients' ? 'Search by patient name or number' : 'Search'} <input value={search} maxLength={160} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label>
        <label>Status <select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>
          <option value="all">All</option>{statuses[resource].map(value => <option key={value} value={value}>{display(value)}</option>)}
        </select></label>
      </div>
      {!current && <p className="empty" role="status">Loading {labels[resource].toLowerCase()}…</p>}
      {current?.error && <div className="empty"><p className="error" role="alert">{current.error}</p>
        <button onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
      {data && (data.data.length ? <div className="table-scroll" role="region" tabIndex={0} aria-label={labels[resource]}><table><thead><tr>
        {headers.map(column => <th key={column} scope="col">{column}</th>)}<th scope="col">Actions</th>
      </tr></thead><tbody>{data.data.map(row => <tr key={row.id}>
        {rowValues(resource, row, fields).map((value, index) => <td key={headers[index]}>
          {value ?? <span className="unavailable">Unavailable</span>} {index === 0 && createdId === row.id && <span className="badge">New</span>}
        </td>)}
        <td>{rowActions(resource, row, can).map(([mode, label]) => <button key={mode} className="quiet" onClick={() => setEdit({ mode, row })}>{label}</button>)}
          {resource === 'appointments' && row.patientId && user.roles.includes('Doctor') &&
            user.permissions.includes('records.create') && ['checked_in', 'completed'].includes(row.status) &&
            <Link to="../medical-records" state={{ appointmentId: row.id }}>Open encounter</Link>}
        </td>
      </tr>)}</tbody></table></div> : <p className="empty">{search.trim() || status !== 'all' ? 'No matching records.' : 'No ' + labels[resource].toLowerCase() + ' available.'}</p>)}
      {data && (resource !== 'patients' || data.meta.total > data.meta.limit || page > 1) && <div className="heading toolbar"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} · {data.meta.total} results</span>
        <button disabled={page * data.meta.limit >= data.meta.total} onClick={() => setPage(page + 1)}>Next</button></div>}
    </div>
    {adding && <Editor resource={resource} mode="create" close={closeEditor} saved={saved} />}
    {edit?.mode === 'schedule' && <SlotSchedule doctor={edit.row} close={() => setEdit(null)} />}
    {edit?.mode === 'view' && <Dialog title="Patient details" close={() => setEdit(null)}>
      <dl className="patient-details">{patientColumns(edit.row).map(field =>
        <div key={field[0]}><dt>{field[1]}</dt><dd>{patientValue(edit.row, field)}</dd></div>)}</dl>
    </Dialog>}
    {edit && !['schedule', 'view'].includes(edit.mode) && <Editor resource={resource} {...edit} close={() => {
      setEdit(null)
      setRevision(value => value + 1)
    }} saved={saved} />}
  </section>
}
