import { useEffect, useRef, useState } from 'react'
import { errorMessage, request } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'
import './pharmacy.css'

const statusOptions = {
  prescriptions: ['draft', 'signed', 'cancelled', 'dispensed'],
  medicines: ['in_stock', 'low_stock', 'out_of_stock'],
}
const summaryLabels = {
  prescriptions: { total: 'Prescriptions', today: 'Created today', pending: 'Pending', dispensed: 'Dispensed' },
  medicines: { total: 'Medicines', lowStock: 'Low stock', outOfStock: 'Out of stock', expiringBatches: 'Batches expiring within 30 days' },
}
const display = value => value.replaceAll('_', ' ')
const formFields = event => Object.fromEntries(new FormData(event.currentTarget))
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function PrescriptionSummary({ detail, printable }) {
  const events = [['Created', detail.createdAt], ['Signed', detail.signedAt], ['Dispensed', detail.dispensedAt]]
  return <div className={printable ? 'prescription-document' : undefined}>
    <h2>Prescription</h2>
    <p className="clinical-text">Reference {detail.id}</p>
    {detail.recordId && <p className="clinical-text">Encounter {detail.recordId}</p>}
    <p>Status <strong className="pharmacy-status">{display(detail.status)}</strong></p>
    <h3>History</h3>
    <ul>{events.filter(([, time]) => time).map(([label, time]) =>
      <li key={label}>{label} <time dateTime={time}>{timestamp.format(new Date(time))}</time></li>)}</ul>
  </div>
}

function MedicineFields({ medicine }) {
  return <>
    <label>SKU <input name="sku" required maxLength={40} defaultValue={medicine?.sku} /></label>
    <label>Name <input name="name" required maxLength={160} defaultValue={medicine?.name} /></label>
    <label>Category <input name="category" required maxLength={160} defaultValue={medicine?.category} /></label>
    <label>Reorder level <input name="reorderLevel" type="number" min="0" max="1000000" required defaultValue={medicine?.reorderLevel} /></label>
    <label>Unit price <input name="unitPrice" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required defaultValue={medicine?.unitPrice} /></label>
  </>
}

function ReferenceChoice({ resource, name, label, describe, initial, onSelect }) {
  const [search, setSearch] = useState('')
  const [choice, setChoice] = useState(initial)
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      request({ url: '/' + resource, params: { search }, signal })
        .then(({ data }) => { if (!signal.aborted) setResult({ search, data }) })
        .catch(error => { if (!signal.aborted) setResult({ search, error: errorMessage(error) }) })
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [resource, search])
  const current = result?.search === search ? result : null
  const choices = current?.data ?? []
  const visible = choice && !choices.some(entry => entry.id === choice.id) ? [choice, ...choices] : choices
  return <>
    <label>Find {label.toLowerCase()} <input value={search} maxLength={resource === 'medical-records' ? 36 : 160}
      onChange={event => setSearch(event.target.value)} /></label>
    {current?.error && <p role="alert" className="error">{current.error}</p>}
    {!current && <p role="status">Loading options…</p>}
    {current?.data?.length === 0 && <p>No matching options.</p>}
    <label>{label} <select name={name} required value={choice?.id ?? ''} onChange={event => {
      const entry = visible.find(row => row.id === event.target.value)
      setChoice(entry)
      onSelect?.(entry)
    }}>
      <option value="">Select {label.toLowerCase()}</option>
      {visible.map(entry => <option value={entry.id} key={entry.id}>{describe(entry)}</option>)}
    </select></label>
  </>
}

function ItemFields({ item }) {
  return <>
    <ReferenceChoice label="Medicine" name="medicineId" resource="medicines"
      initial={item && { id: item.medicineId, name: item.medicineName }}
      describe={entry => entry.sku ? entry.name + ' · ' + entry.sku : entry.name} />
    <label>Dose <input name="dose" required maxLength={160} defaultValue={item?.dose} /></label>
    <label>Frequency <input name="frequency" required maxLength={160} defaultValue={item?.frequency} /></label>
    <label>Duration <input name="duration" required maxLength={160} defaultValue={item?.duration} /></label>
    <label>Quantity <input name="quantity" type="number" min="1" max="1000000" required defaultValue={item?.quantity} /></label>
  </>
}

function Prescription({ detail, allowed, busy, mutate, path }) {
  const [editing, setEditing] = useState(null)
  const retryKeys = useRef(new Map())
  const editable = detail.status === 'draft' && allowed('update')
  const version = detail.version

  function saveItem(event) {
    event.preventDefault()
    const fields = formFields(event)
    const item = { ...fields, quantity: Number(fields.quantity) }
    if (!editing) return void mutate('POST', path + '/items', { ...item, version })
    const items = detail.items.map(({ id, medicineId, dose, frequency, duration, quantity }) =>
      id === editing ? item : { medicineId, dose, frequency, duration, quantity })
    void mutate('PATCH', path, { items, version })
  }

  function removeItem(id) {
    if (!window.confirm('Remove this item from the draft?')) return
    const items = detail.items.filter(item => item.id !== id).map(({ medicineId, dose, frequency, duration, quantity }) =>
      ({ medicineId, dose, frequency, duration, quantity }))
    void mutate('PATCH', path, { items, version })
  }

  function act(event, action) {
    event.preventDefault()
    if (!window.confirm('Confirm ' + action + ' for this prescription.')) return
    const fields = formFields(event)
    let headers
    if (action === 'dispense') {
      if (!retryKeys.current.has(version)) retryKeys.current.set(version, crypto.randomUUID())
      headers = { 'Idempotency-Key': retryKeys.current.get(version) }
    }
    void mutate('POST', path + '/actions', { action, version, ...fields }, headers)
  }

  return <>
    <h3>Medicine items</h3>
    {detail.items.length ? <ul>{detail.items.map(item => <li key={item.id}>
      {item.medicineName} · {item.dose} · {item.frequency} · {item.duration} · {item.quantity} units
      {editable && <><button type="button" disabled={busy} onClick={() => setEditing(item.id)}>Edit</button>
        <button type="button" disabled={busy} onClick={() => removeItem(item.id)}>Remove</button></>}
    </li>)}</ul> : <p>No prescription items.</p>}
    {editable && <form key={editing ?? 'new'} className="clinical-form prescription-controls" onSubmit={saveItem}>
      <h3>{editing ? 'Edit item' : 'Add item'}</h3>
      <ItemFields item={detail.items.find(item => item.id === editing)} />
      <button disabled={busy}>{editing ? 'Save item' : 'Add item'}</button>
      {editing && <button type="button" onClick={() => setEditing(null)}>Cancel edit</button>}
    </form>}
    {[
      ['sign', 'Sign prescription', detail.status === 'draft' && detail.items.length > 0],
      ['cancel', 'Cancel prescription', ['draft', 'signed'].includes(detail.status)],
      ['dispense', 'Confirm dispensing', detail.status === 'signed'],
    ].filter(([action, , available]) => available && allowed(action)).map(([action, label]) =>
      <form key={action} className="clinical-form prescription-controls" onSubmit={event => act(event, action)}>
        {action === 'cancel' && <label>Cancellation reason <input name="reason" required maxLength={160} /></label>}
        <button disabled={busy}>{label}</button>
      </form>)}
  </>
}

function Inventory({ detail, allowed, busy, mutate, path }) {
  return <>
    <p>{detail.availableQuantity} available · Reorder level {detail.reorderLevel} · Unit price {detail.unitPrice}</p>
    {allowed('update') && <form className="clinical-form" onSubmit={event => {
      event.preventDefault()
      const fields = formFields(event)
      void mutate('PATCH', path, { ...fields, reorderLevel: Number(fields.reorderLevel), version: detail.version })
    }}>
      <h3>Edit catalog entry</h3><MedicineFields medicine={detail} /><button disabled={busy}>Save catalog entry</button>
    </form>}
    {detail.batches && <><h3>Batches</h3>{detail.batches.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Medicine batches">
      <table><thead><tr><th scope="col">Batch</th><th scope="col">Expiry date</th><th scope="col">Units on hand</th><th scope="col">Status</th></tr></thead>
        <tbody>{detail.batches.map(batch => <tr key={batch.id}>
          <th scope="row">{batch.batchNo}</th><td><time dateTime={batch.expiryDate}>{batch.expiryDate}</time></td>
          <td>{batch.quantity}</td><td><span className={'pharmacy-status batch-' + batch.status}>{display(batch.status ?? '')}</span></td>
        </tr>)}</tbody>
      </table></div> : <p>No batches received.</p>}</>}
    {detail.movements && <><h3>Recent stock movements</h3>{detail.movements.length ? <ul>{detail.movements.map(movement =>
      <li key={movement.id}>{new Date(movement.createdAt).toLocaleString()} · {movement.batchNo} · {movement.reason} · {movement.delta}</li>)}</ul>
      : <p>No stock movements.</p>}</>}
    {allowed('receive') && <form className="clinical-form" onSubmit={event => {
      event.preventDefault()
      const fields = formFields(event)
      if (window.confirm('Record this batch receipt?')) {
        void mutate('POST', path + '/batches', { ...fields, quantity: Number(fields.quantity) })
      }
    }}>
      <h3>Receive batch</h3>
      <label>Batch number <input name="batchNo" required maxLength={160} /></label>
      <label>Expiry date <input name="expiryDate" type="date" required /></label>
      <label>Quantity <input name="quantity" type="number" min="1" max="1000000" required /></label>
      <button disabled={busy}>Receive batch</button>
    </form>}
  </>
}

export function PharmacyPage({ resource }) {
  const { user } = useAuth()
  const allowed = action => user.permissions.includes(resource + '.' + action)
  const readable = allowed('read')
  const prescriptions = resource === 'prescriptions'
  const path = '/' + resource
  const [filters, setFilters] = useState({ page: 1 })
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState(null)
  const [listing, setListing] = useState(null)
  const [entry, setEntry] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [busy, setBusy] = useState(false)
  const [encounter, setEncounter] = useState(null)
  const listKey = JSON.stringify([filters, revision])
  const current = listing?.key === listKey ? listing : null
  const detailKey = selected + ':' + revision
  const currentEntry = entry?.key === detailKey ? entry : null

  useEffect(() => {
    if (!readable) return
    const controller = new AbortController()
    const signal = controller.signal
    request({ url: path, params: filters, signal })
      .then(result => { if (!signal.aborted) setListing({ key: listKey, result }) })
      .catch(error => { if (!signal.aborted) setListing({ key: listKey, error: errorMessage(error) }) })
    return () => controller.abort()
  }, [readable, path, filters, listKey])

  useEffect(() => {
    if (!readable || !selected) return
    const controller = new AbortController()
    const signal = controller.signal
    request({ url: path + '/' + selected, signal })
      .then(({ data }) => { if (!signal.aborted) setEntry({ key: detailKey, data }) })
      .catch(error => { if (!signal.aborted) setEntry({ key: detailKey, error: errorMessage(error) }) })
    return () => controller.abort()
  }, [readable, path, selected, detailKey])

  const refresh = () => setRevision(value => value + 1)
  async function mutate(method, url, data, headers) {
    setBusy(true)
    setFeedback(null)
    try {
      const response = await request({ method, url, data, headers })
      setSelected(response.data.id)
      setFeedback({ status: 'Changes saved.' })
      refresh()
    } catch (failure) {
      setFeedback({ error: errorMessage(failure) })
      if (failure.response?.status === 409) refresh()
    } finally {
      setBusy(false)
    }
  }

  if (!readable) return <section className="panel"><h1>Access denied</h1></section>
  const result = current?.result
  const detail = currentEntry?.data
  const printable = prescriptions && detail?.recordId && ['signed', 'dispensed'].includes(detail.status)
  const summaries = Object.entries(summaryLabels[resource]).filter(([key]) =>
    key !== 'expiringBatches' || user.roles.includes('Pharmacist'))
  return <section className="pharmacy-page">
    <h1>{prescriptions ? 'Prescriptions' : 'Pharmacy'}</h1>
    {feedback?.status && <p role="status">{feedback.status}</p>}
    {feedback?.error && <p className="error" role="alert">{feedback.error}</p>}
    <div className="clinical-summary">{summaries.map(([key, label]) =>
      <article className="panel" key={key}><strong>{result?.meta.counts[key] ?? '—'}</strong><p>{label}</p></article>)}</div>
    {allowed('create') && <form data-create="" className="panel clinical-form" onSubmit={event => {
      event.preventDefault()
      const fields = formFields(event)
      void mutate('POST', path, prescriptions ? fields : { ...fields, reorderLevel: Number(fields.reorderLevel) })
    }}>
      <h2>{prescriptions ? 'New prescription' : 'Add medicine'}</h2>
      {prescriptions ? <>
        <ReferenceChoice label="Encounter" name="recordId" resource="medical-records" onSelect={setEncounter}
          describe={record => record.id + ' · ' + display(record.status)} />
        <input type="hidden" name="doctorId" value={encounter?.doctorId ?? ''} />
      </> : <MedicineFields />}
      <button disabled={busy}>{prescriptions ? 'Create draft' : 'Add medicine'}</button>
    </form>}
    <form className="panel clinical-form" onSubmit={event => {
      event.preventDefault()
      setFilters({ ...formFields(event), page: 1 })
    }}>
      <label>Search {prescriptions ? 'by prescription ID' : 'by SKU, name or category'} <input name="search" maxLength={160} /></label>
      <label>Status <select name="status"><option value="all">All</option>
        {statusOptions[resource].map(status => <option value={status} key={status}>{display(status)}</option>)}
      </select></label>
      <button>Search</button>
    </form>
    <section className="panel">
      {!current && <p role="status">Loading entries…</p>}
      {current?.error && <><p role="alert" className="error">{current.error}</p><button onClick={refresh}>Retry</button></>}
      {result?.data.length === 0 && <p>No matching entries.</p>}
      {result?.data.length > 0 && <div className="table-scroll" role="region" tabIndex={0}
        aria-label={resource === 'prescriptions' ? 'Prescriptions' : 'Medicines'}><table>
        <thead><tr><th scope="col">{prescriptions ? 'Prescription ID' : 'Medicine'}</th><th scope="col">Status</th>
          {!prescriptions && <th scope="col">Available quantity</th>}</tr></thead>
        <tbody>{result.data.map(row => <tr key={row.id}>
          <td><button disabled={busy} onClick={() => setSelected(row.id)}>{row.name ? row.name + ' · ' + row.sku : row.id}</button></td>
          <td>{display(row.status)}</td>{!prescriptions && <td>{row.availableQuantity}</td>}
        </tr>)}</tbody>
      </table></div>}
      {result && <div className="heading toolbar">
        <button disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>Previous</button>
        <span>Page {filters.page} · {result.meta.total} results</span>
        <button disabled={filters.page * result.meta.limit >= result.meta.total}
          onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>Next</button>
      </div>}
    </section>
    {selected && !currentEntry && <p role="status">Loading details…</p>}
    {currentEntry?.error && <p role="alert" className="error">{currentEntry.error}</p>}
    {detail && <section className="panel pharmacy-detail">
      {prescriptions ? <>
        <PrescriptionSummary detail={detail} printable={printable} />
        {printable && <button type="button" className="secondary prescription-controls" onClick={() => window.print()}>Print prescription</button>}
      </> : <><h2>{detail.name}</h2><p>Status <strong className="pharmacy-status">{display(detail.status)}</strong></p></>}
      {prescriptions ? <Prescription key={detail.id + ':' + detail.version} detail={detail} allowed={allowed} busy={busy} mutate={mutate} path={path + '/' + detail.id} />
        : <Inventory key={detail.id + ':' + detail.version} detail={detail} allowed={allowed} busy={busy} mutate={mutate} path={path + '/' + detail.id} />}
    </section>}
  </section>
}
