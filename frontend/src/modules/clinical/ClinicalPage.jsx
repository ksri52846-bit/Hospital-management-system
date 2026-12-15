import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { errorMessage, request } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'

const states = { records: ['draft', 'signed', 'released'], 'lab-orders': ['requested', 'collected', 'processing', 'verified', 'released'] }

export function ClinicalPage({ records = false }) {
  const { user } = useAuth()
  const { state } = useLocation()
  const appointmentId = records ? state?.appointmentId : undefined
  const resource = records ? 'records' : 'lab-orders'
  const path = records ? '/medical-records' : '/lab-orders'
  const allowed = action => user.permissions.includes(resource + '.' + action)
  const canRead = allowed('read')
  const canOrder = user.permissions.includes('lab-orders.create') && user.permissions.includes('lab-tests.read')
  const canCreateRecord = records && allowed('create')
  const [appointment, setAppointment] = useState(null)
  const [filter, setFilter] = useState({ page: 1 })
  const [list, setList] = useState(null)
  const [counts, setCounts] = useState({})
  const [catalog, setCatalog] = useState(null)
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [files, setFiles] = useState(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!canCreateRecord || !appointmentId) return
    const controller = new AbortController()
    const { signal } = controller
    request({ url: '/appointments/' + appointmentId, signal })
      .then(({ data }) => { if (!signal.aborted) setAppointment(data) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [appointmentId, canCreateRecord])

  useEffect(() => {
    if (!canRead) return
    const controller = new AbortController()
    const signal = controller.signal
    request({ url: path, params: filter, signal })
      .then(result => { if (!signal.aborted) setList(result) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [canRead, path, filter, revision])

  useEffect(() => {
    if (!canRead) return
    const controller = new AbortController()
    const signal = controller.signal
    const loadCounts = states[resource].map(async status => {
      const { meta } = await request({ url: path, params: { status, limit: 1 }, signal })
      return [status, meta.total]
    })
    Promise.all(loadCounts)
      .then(result => { if (!signal.aborted) setCounts(Object.fromEntries(result)) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    if (canOrder) request({ url: '/lab-tests', signal })
      .then(({ data }) => { if (!signal.aborted) setCatalog(data) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [canRead, canOrder, path, resource, revision])

  useEffect(() => {
    if (!selected || !canRead) return
    const controller = new AbortController()
    const signal = controller.signal
    const url = path + '/' + selected
    request({ url, signal })
      .then(({ data }) => { if (!signal.aborted) setDetail(data) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    if (records) request({ url: url + '/files', signal })
      .then(({ data }) => { if (!signal.aborted) setFiles(data) })
      .catch(failure => { if (!signal.aborted) setError(errorMessage(failure)) })
    return () => controller.abort()
  }, [canRead, path, records, revision, selected])

  function open(id) {
    if (id === selected) return
    setError('')
    setDetail(null)
    setFiles(null)
    setSelected(id)
  }

  async function mutate(method, url, data, selectResult = true) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await request({ method, url, data })
      if (selectResult) open(result.data.id)
      setMessage(selectResult ? 'Changes saved.' : 'Laboratory order placed.')
      setRevision(value => value + 1)
    } catch (failure) {
      setError(errorMessage(failure))
      if (failure.response?.status === 409) setRevision(value => value + 1)
    } finally {
      setBusy(false)
    }
  }

  function create(event) {
    event.preventDefault()
    const fields = [...new FormData(event.currentTarget)].filter(([, value]) => value !== '')
    void mutate('POST', path, Object.fromEntries(fields))
  }

  function recordAction(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (!window.confirm('Confirm you want to ' + fields.action + ' this note.')) return
    void mutate('POST', path + '/' + selected + '/actions', { ...fields, version: detail.version })
  }

  function orderFromEncounter(event) {
    event.preventDefault()
    const testId = new FormData(event.currentTarget).get('testId')
    const { id: medicalRecordId, patientId, doctorId } = detail
    void mutate('POST', '/lab-orders', { testId, medicalRecordId, patientId, doctorId }, false)
  }

  if (!canRead) return <section className="panel"><h1>Access denied</h1></section>
  const sourceAppointment = appointment?.id === appointmentId && appointment?.patientId ? appointment : null

  return <section>
    <h1>{records ? 'Medical records' : 'Laboratory'}</h1>
    <div className="clinical-summary">{states[resource].map(status =>
      <article className="panel" key={status}><strong>{counts[status] ?? '—'}</strong><p>{status}</p></article>)}</div>
    {error && <p role="alert" className="error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {allowed('create') && <form data-create="" key={sourceAppointment?.id ?? 'manual'} className="panel clinical-form" onSubmit={create}>
      <h2>{records ? 'Open encounter' : 'Order a test'}</h2>
      <label>Patient ID <input name="patientId" required maxLength={36} defaultValue={sourceAppointment?.patientId} readOnly={Boolean(sourceAppointment)} /></label>
      <label>Doctor ID <input name="doctorId" required maxLength={36} defaultValue={sourceAppointment?.doctorId} readOnly={Boolean(sourceAppointment)} /></label>
      {records ? <>
        <label>Appointment ID <input name="appointmentId" maxLength={36} defaultValue={sourceAppointment?.id} readOnly={Boolean(sourceAppointment)} /></label>
        <label>Notes <textarea name="notes" maxLength={4000} /></label>
      </> : <>
        <label>Encounter ID <input name="medicalRecordId" maxLength={36} /></label>
        <label>Appointment ID <input name="appointmentId" maxLength={36} /></label>
        <TestChoice catalog={catalog} />
      </>}
      <button disabled={busy || (!records && !catalog?.length)}>{records ? 'Create draft' : 'Place order'}</button>
    </form>}
    <form className="panel clinical-form" onSubmit={event => {
      event.preventDefault()
      setError('')
      setList(null)
      setFilter({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1 })
    }}>
      <label>Search by ID <input name="search" maxLength={36} /></label>
      <label>Status <select name="status"><option value="all">All</option>
        {states[resource].map(status => <option key={status}>{status}</option>)}
      </select></label>
      <button>Search</button>
    </form>
    <section className="panel">
      <h2>{records ? 'Records' : 'Orders'}</h2>
      {!list && !error && <p role="status">Loading…</p>}
      {list?.data.length === 0 && <p>No matching entries.</p>}
      {list?.data.length > 0 && <div className="table-scroll clinical-directory" tabIndex={0}
        role="region" aria-label={records ? 'Medical records' : 'Laboratory orders'}>
        <table>
          <thead><tr><th scope="col">{records ? 'Record ID' : 'Test'}</th><th scope="col">Status</th></tr></thead>
          <tbody>{list.data.map(row => <tr key={row.id}>
            <th scope="row"><button type="button" className="quiet" disabled={busy}
              onClick={() => open(row.id)}>{row.testName ?? row.id}</button></th>
            <td><span className="badge">{row.status}</span></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {list && list.meta.total > list.meta.limit && <div>
        <button disabled={filter.page === 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Previous</button>
        <span> Page {filter.page} </span>
        <button disabled={filter.page * list.meta.limit >= list.meta.total}
          onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Next</button>
      </div>}
    </section>
    {selected && !detail && !error && <p role="status">Loading details…</p>}
    {detail && <section className="panel">
      <h2>{records ? 'Encounter' : detail.testName}</h2>
      <p className="clinical-text">{detail.id}</p><p>Status {detail.status}</p>
      {records ? <>
        {detail.status === 'draft' && allowed('update') ? <form className="clinical-form" key={detail.id + ':' + detail.version}
          onSubmit={event => {
            event.preventDefault()
            const notes = new FormData(event.currentTarget).get('notes')
            void mutate('PATCH', path + '/' + selected, { notes, version: detail.version })
          }}>
          <label>Encounter notes <textarea name="notes" defaultValue={detail.notes} maxLength={4000} /></label>
          <button disabled={busy}>Save draft</button>
        </form> : <p className="clinical-text">{detail.notes}</p>}
        {[
          ['sign', 'Sign note', detail.status === 'draft'],
          ['release', 'Release note', detail.status === 'signed'],
          ['amend', 'Create amendment', detail.status !== 'draft'],
        ].filter(([action, , visible]) => visible && allowed(action)).map(([action, title]) =>
          <form key={detail.id + action} className="clinical-form" onSubmit={recordAction}>
            <input type="hidden" name="action" value={action} />
            {action === 'amend' && <label>Amendment reason <input name="reason" maxLength={240} required /></label>}
            <button disabled={busy}>{title}</button>
          </form>)}
        <h3>Attachments</h3>
        {files?.length > 0 && <ul>{files.map(file => <li key={file.id}>{file.mimeType} · {file.sizeBytes} bytes · {file.scanStatus}</li>)}</ul>}
        {files?.length === 0 && <p>No attachments available.</p>}
        <h3>Released laboratory reports</h3>
        {canOrder && <form key={detail.id} className="clinical-form" onSubmit={orderFromEncounter}>
          <TestChoice catalog={catalog} />
          <button disabled={busy || !catalog?.length}>Order test for this encounter</button>
        </form>}
        {detail.labResults?.length ? <ul>{detail.labResults.map(report =>
          <li key={report.id}>{report.testName} · {report.result} {report.unit}</li>)}</ul> : <p>No released results.</p>}
      </> : detail.status === 'released' && <p className="clinical-text">{detail.result} {detail.unit}</p>}
    </section>}
  </section>
}

function TestChoice({ catalog }) {
  return <>
    <label>Laboratory test <select name="testId" required defaultValue="" disabled={!catalog?.length}>
      <option value="" disabled>Select a test</option>
      {catalog?.map(test => <option key={test.id} value={test.id}>{test.code} · {test.name}</option>)}
    </select></label>
    {catalog?.length === 0 && <p>No tests are available.</p>}
  </>
}
