import { useEffect, useState } from 'react'
import { errorMessage, request } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'
import { StaffAccountChoice } from '../users/StaffAccountChoice.jsx'
import './ward-nursing.css'

const formData = event => Object.fromEntries(new FormData(event.currentTarget))
const time = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const labels = { on_shift: 'On shift', off_duty: 'Off duty', active: 'Active', inactive: 'Inactive' }
const uuidPattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

function useResource(url, filters, revision) {
  const [state, setState] = useState(null)
  const key = JSON.stringify([url, filters, revision])
  useEffect(() => {
    if (!url) return
    const controller = new AbortController()
    request({ url, params: filters, signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setState({ key, data }) })
      .catch(error => { if (!controller.signal.aborted) setState({ key, error: errorMessage(error) }) })
    return () => controller.abort()
  }, [url, filters, key])
  return state?.key === key ? state : null
}

function EntryForm({ wards, detail, busy, submit }) {
  return <form data-create={detail ? undefined : ''} className="panel ward-form" onSubmit={event => {
    event.preventDefault()
    const fields = formData(event)
    if (wards) fields.active = fields.active === 'true'
    if (detail) fields.version = detail.version
    void submit(fields)
  }}>
    <h2>{detail ? 'Edit' : 'Add'} {wards ? 'ward' : 'nurse profile'}</h2>
    {wards ? <>
      <label>Name<input name="name" required maxLength={160} defaultValue={detail?.name} /></label>
      <label>Type<input name="type" required maxLength={160} defaultValue={detail?.type} /></label>
      <label>Status<select name="active" defaultValue={String(detail?.active ?? true)}>
        <option value="true">Active</option><option value="false">Inactive</option>
      </select></label>
    </> : <>
      {!detail && <StaffAccountChoice role="Nurse" />}
      <label>Nurse registration<input name="registrationNo" required maxLength={160} defaultValue={detail?.registrationNo} /></label>
      <label>Duty status<select name="dutyStatus" defaultValue={detail?.dutyStatus ?? 'off_duty'}>
        <option value="off_duty">Off duty</option><option value="on_shift">On shift</option>
      </select></label>
    </>}
    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
  </form>
}

function WardDetail({ detail, busy, mutate, allowed }) {
  const [transfer, setTransfer] = useState(null)
  const available = detail.bedList.filter(bed => bed.available)
  const path = '/wards/' + detail.id
  return <section className="panel ward-detail">
    <h2>{detail.name} beds</h2>
    {detail.bedList.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Ward beds">
      <table><thead><tr><th scope="col">Bed</th><th scope="col">Availability</th>
        {allowed('admissions.transfer') && <th scope="col">Allocation actions</th>}</tr></thead>
        <tbody>{detail.bedList.map(bed => <tr key={bed.id}>
          <th scope="row">{bed.bedNo}</th><td>{bed.available ? 'Available' : 'Unavailable'}</td>
          {allowed('admissions.transfer') && <td>{bed.admissionId && <>
            <button type="button" className="quiet" disabled={busy} onClick={() => setTransfer(bed)}>Transfer</button>
            <button type="button" className="quiet" disabled={busy} onClick={() => {
              if (window.confirm('Discharge the admission for bed ' + bed.bedNo + '?')) void mutate('POST', path + '/actions',
                { action: 'discharge', admissionId: bed.admissionId, version: bed.admissionVersion })
            }}>Discharge</button>
          </>}{allowed('wards.beds') && <div><small>Bed ID {bed.id}</small></div>}</td>}
        </tr>)}</tbody>
      </table>
    </div> : <p>No beds.</p>}
    {allowed('wards.beds') && detail.active && <form className="ward-form" onSubmit={event => {
      event.preventDefault()
      void mutate('POST', path + '/beds', formData(event))
    }}>
      <h3>Add bed</h3><label>Bed number<input name="bedNo" required maxLength={160} /></label>
      <button className="primary" disabled={busy}>Add bed</button>
    </form>}
    {allowed('admissions.admit') && available.length > 0 && <form className="ward-form" onSubmit={event => {
      event.preventDefault()
      if (window.confirm('Admit this patient to the selected bed?')) void mutate('POST', '/admissions', formData(event))
    }}>
      <h3>Admit patient</h3><label>Patient ID<input name="patientId" required pattern={uuidPattern} /></label>
      <label>Available bed<select name="bedId" required defaultValue=""><option value="">Select bed</option>
        {available.map(bed => <option key={bed.id} value={bed.id}>{bed.bedNo}</option>)}</select></label>
      <button className="primary" disabled={busy}>Admit</button>
    </form>}
    {transfer && <form className="ward-form" onSubmit={event => {
      event.preventDefault()
      if (window.confirm('Transfer the admission from bed ' + transfer.bedNo + '?')) void mutate('POST', path + '/actions',
        { action: 'transfer', admissionId: transfer.admissionId, version: transfer.admissionVersion, ...formData(event) })
    }}>
      <h3>Transfer from bed {transfer.bedNo}</h3>
      <label>Destination bed ID<input name="bedId" required pattern={uuidPattern} list="ward-transfer-beds" /></label>
      <datalist id="ward-transfer-beds">{available.map(bed => <option key={bed.id} value={bed.id}>{bed.bedNo}</option>)}</datalist>
      <button className="primary" disabled={busy}>Confirm transfer</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => setTransfer(null)}>Cancel</button>
    </form>}
    {detail.recentAdmissions && <>
      <h3>Recent admissions</h3>
      {detail.recentAdmissions.length ? <ul>{detail.recentAdmissions.map(admission =>
        <li key={admission.id}>Bed {admission.bedNo} · {time.format(new Date(admission.admittedAt))} · {admission.closedAt ? 'Closed ' + time.format(new Date(admission.closedAt)) : 'Active'}</li>)}</ul>
        : <p>No admissions recorded.</p>}
    </>}
  </section>
}

function NurseDetail({ detail, busy, mutate, allowed }) {
  const [validation, setValidation] = useState('')
  return <section className="panel ward-detail">
    <h2>Shift history</h2>
    {detail.shifts.length ? <ul>{detail.shifts.map(shift => <li key={shift.id}>
      {shift.wardName} · {time.format(new Date(shift.startsAt))} to {time.format(new Date(shift.endsAt))}
    </li>)}</ul> : <p>No shifts scheduled.</p>}
    {allowed('nurses.shifts') && <form className="ward-form" onSubmit={event => {
      event.preventDefault()
      const fields = formData(event)
      const start = new Date(fields.startsAt)
      const end = new Date(fields.endsAt)
      if (!(start < end)) { setValidation('End must be after start.'); return }
      setValidation('')
      void mutate('POST', '/nurses/' + detail.id + '/shifts',
        { wardId: fields.wardId, startsAt: start.toISOString(), endsAt: end.toISOString() })
    }}>
      <h3>Schedule shift</h3>
      <label>Ward ID<input name="wardId" required pattern={uuidPattern} /></label>
      <label>Start (local time)<input name="startsAt" type="datetime-local" required /></label>
      <label>End (local time)<input name="endsAt" type="datetime-local" required /></label>
      {validation && <p className="error" role="alert">{validation}</p>}
      <button className="primary" disabled={busy}>Schedule shift</button>
    </form>}
  </section>
}

export function WardNursingPage({ resource }) {
  const { user } = useAuth()
  const allowed = permission => user.permissions.includes(permission)
  const readable = allowed(resource + '.read')
  const wards = resource === 'wards'
  const path = '/' + resource
  const [filters, setFilters] = useState({ page: 1 })
  const [selected, setSelected] = useState(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const listing = useResource(readable ? path : null, filters, revision)
  const entry = useResource(readable && selected ? path + '/' + selected : null, undefined, revision)
  const detail = entry?.data?.data
  const refresh = () => setRevision(value => value + 1)

  async function mutate(method, url, data) {
    if (busy) return
    setBusy(true)
    setFeedback(null)
    try {
      const result = await request({ method, url, data })
      if (method === 'POST' && path === url) {
        setSelected(result.data.id)
        setFilters({ page: 1 })
      }
      refresh()
      setFeedback({ message: 'Changes saved.' })
    } catch (error) {
      setFeedback({ error: errorMessage(error) })
      if (error.response?.status === 409) refresh()
    } finally {
      setBusy(false)
    }
  }
  if (!readable) return <section><h1>Access denied</h1></section>
  const result = listing?.data
  const metrics = wards ? { total: 'Wards', beds: 'Beds', available: 'Available beds' }
    : { total: 'Nurses', onShift: 'On shift', offDuty: 'Off duty' }
  return <section className="ward-workspace">
    <h1>{wards ? 'Wards and admissions' : 'Nursing roster'}</h1>
    {feedback?.message && <p role="status">{feedback.message}</p>}
    {feedback?.error && <p className="error" role="alert">{feedback.error}</p>}
    <div className="metrics">{Object.entries(metrics).map(([key, label]) =>
      <article key={key} className="panel metric"><div><h2>{label}</h2><strong>{result?.meta.counts[key] ?? '—'}</strong></div></article>)}</div>
    {allowed(resource + '.create') && <EntryForm wards={wards} busy={busy} submit={input => mutate('POST', path, input)} />}
    <section className="panel ward-detail">
      <h2>{wards ? 'Ward directory' : 'Nurse directory'}</h2>
      <form key={JSON.stringify([filters.search, filters.status])} className="ward-form" onSubmit={event => {
        event.preventDefault()
        setFilters({ ...formData(event), page: 1 })
      }}>
        <label>{wards ? 'Ward name or type' : 'Nurse registration'}<input name="search" type="search" defaultValue={filters.search} maxLength={160} /></label>
        <label>Status<select name="status" defaultValue={filters.status}><option value="all">All statuses</option>
          {(wards ? ['active', 'inactive'] : ['on_shift', 'off_duty']).map(status => <option key={status} value={status}>{labels[status]}</option>)}
        </select></label>
        <button className="secondary">Search</button>
      </form>
      {!listing && <p role="status">Loading…</p>}
      {listing?.error && <><p className="error" role="alert">{listing.error}</p><button className="secondary" onClick={refresh}>Reload</button></>}
      {result?.data.length === 0 && <p>No matching entries.</p>}
      {result?.data.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label={wards ? 'Wards' : 'Nurses'}>
        <table><thead><tr><th scope="col">{wards ? 'Ward' : 'Registration'}</th><th scope="col">Status</th>
          {wards && <th scope="col">Available beds</th>}</tr></thead><tbody>{result.data.map(row =>
          <tr key={row.id}><th scope="row"><button className="quiet" type="button" disabled={busy}
            aria-current={row.id === selected ? 'true' : undefined} onClick={() => setSelected(row.id)}>{row.name ?? row.registrationNo}</button></th>
            <td>{labels[row.status]}</td>{wards && <td>{row.available}</td>}</tr>)}</tbody></table>
      </div>}
      {result && <div className="heading ward-pagination">
        <button className="secondary" disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
        <span>Page {filters.page} · {result.meta.total} results</span>
        <button className="secondary" disabled={filters.page * result.meta.limit >= result.meta.total}
          onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
      </div>}
    </section>
    {selected && !entry && <p role="status">Loading details…</p>}
    {entry?.error && <p className="error" role="alert">{entry.error}</p>}
    {detail && allowed(resource + '.update') && <EntryForm key={detail.id + ':' + detail.version} detail={detail} wards={wards}
      busy={busy} submit={input => mutate('PATCH', path + '/' + detail.id, input)} />}
    {wards && detail && allowed('nurses.shifts') && <p>Ward ID <code>{detail.id}</code></p>}
    {detail && (wards
      ? <WardDetail key={detail.id + ':' + revision} detail={detail} busy={busy} mutate={mutate} allowed={allowed} />
      : <NurseDetail key={detail.id + ':' + revision} detail={detail} busy={busy} mutate={mutate} allowed={allowed} />)}
  </section>
}
