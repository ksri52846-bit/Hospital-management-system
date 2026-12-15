import { useEffect, useState } from 'react'
import { useAuth } from '../../context/Auth.jsx'
import { errorMessage } from '../../app/api.js'
import { BillDetail } from './BillDetail.jsx'
import * as api from './api.js'
import './billing.css'

function NewBill({ create, busy }) {
  const [search, setSearch] = useState('')
  const [options, setOptions] = useState([])
  const [message, setMessage] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    if (search.trim()) {
      const timer = setTimeout(async () => {
        try {
          const { data } = await api.patients(search.trim(), controller.signal)
          if (!controller.signal.aborted) {
            setOptions(data)
            setMessage(data.length ? '' : 'No active patients found.')
          }
        } catch (error) {
          if (!controller.signal.aborted) setMessage(errorMessage(error))
        }
      }, 300)
      return () => { clearTimeout(timer); controller.abort() }
    }
  }, [search])
  return <section className="panel">
    <h2>New draft</h2>
    <form data-create="" className="billing-row" onSubmit={event => {
      event.preventDefault()
      create(new FormData(event.currentTarget).get('patientId'))
    }}>
      <label>Patient name or number<input type="search" maxLength={160} value={search} onChange={event => {
        setOptions([])
        setMessage(event.target.value.trim() ? 'Searching…' : '')
        setSearch(event.target.value)
      }} /></label>
      <label>Patient<select name="patientId" required defaultValue="">
        <option value="">Choose a patient</option>
        {options.map(person => <option key={person.id} value={person.id}>{person.fullName} · {person.patientNo}</option>)}
      </select></label>
      <button className="primary" disabled={busy || !options.length}>Create draft</button>
    </form>
    <div role="status">{message}</div>
  </section>
}

function Directory({ list, filter, change, open, busy }) {
  const { data, meta } = list
  return <>
    <div className="metrics">
      {Object.entries({ total: 'Issued total', paid: 'Paid', pending: 'Pending' }).map(([key, label]) =>
        <section className="panel metric" key={key}><div><h2>{label}</h2><strong>{meta.amounts[key]}</strong></div></section>)}
    </div>
    <section className="panel">
      <form className="billing-row billing-filters" onSubmit={event => {
        event.preventDefault()
        change({ ...Object.fromEntries(new FormData(event.currentTarget)), page: 1 })
      }}>
        <label>Bill or patient number<input name="search" defaultValue={filter.search} maxLength={160} /></label>
        <label>Status<select name="status" defaultValue={filter.status}>
          {['all', 'draft', 'issued', 'paid', 'reconciled'].map(value => <option key={value}>{value}</option>)}
        </select></label>
        <button className="secondary" disabled={busy}>Filter</button>
      </form>
      <div className="table-scroll" role="region" tabIndex={0} aria-label="Bill directory"><table aria-label="Bills">
        <thead><tr><th>Bill</th><th>Patient</th><th>Status</th><th>Total</th><th>Paid</th><th>Balance</th></tr></thead>
        <tbody>{data.map(row => <tr key={row.id}>
          <td><button className="quiet" disabled={busy} onClick={() => open(row.id)}>{row.billNo}</button></td>
          <td>{row.patientNo}</td><td>{row.status}</td>
          {['total', 'paid', 'balance'].map(key => <td key={key} className="billing-number">{row[key]}</td>)}
        </tr>)}</tbody>
      </table></div>
      {!data.length && <p>No bills match these filters.</p>}
      <div className="billing-row">
        <button className="secondary" disabled={busy || meta.page === 1} onClick={() => change({ ...filter, page: meta.page - 1 })}>Previous</button>
        <span>Page {meta.page} · {meta.total} bills</span>
        <button className="secondary" disabled={busy || meta.page * meta.limit >= meta.total} onClick={() => change({ ...filter, page: meta.page + 1 })}>Next</button>
      </div>
    </section>
  </>
}

export function BillingPage() {
  const { user } = useAuth()
  const [filter, setFilter] = useState({ page: 1, search: '', status: 'all' })
  const [list, setList] = useState(null)
  const [bill, setBill] = useState(null)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const allowed = user.permissions.includes('bills.read')
  useEffect(() => {
    if (!allowed || bill) return
    const controller = new AbortController()
    setList(null)
    setError('')
    api.bills(filter, controller.signal).then(result => {
      if (!controller.signal.aborted) setList(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    })
    return () => controller.abort()
  }, [filter, bill, allowed])

  async function run(work) {
    setBusy(true)
    setMessage('')
    setError('')
    try { await work() } catch (failure) { setError(errorMessage(failure)) } finally { setBusy(false) }
  }
  function open(id) {
    run(async () => {
      setBill((await api.detail(id)).data)
      setNeedsRefresh(false)
    })
  }
  function create(patientId) {
    run(async () => {
      setBill((await api.submit('', { patientId })).data)
      setFilter({ page: 1, search: '', status: 'all' })
      setMessage('Draft created.')
    })
  }
  function save(path, fields, method) {
    const prompt = path === '/payments' ? 'Record ' + fields.amount + ' by ' + fields.method :
      fields.action === 'issue' ? 'Issue and lock the items' : fields.action === 'reconcile' ? 'Reconcile payment' : 'Save this item'
    if (!window.confirm(prompt + ' for ' + bill.billNo + '?')) return
    run(async () => {
      const { data } = await api.submit('/' + bill.id + path, fields, method)
      if (path === '/payments') {
        setMessage('Payment recorded. Receipt ' + data.id)
        setNeedsRefresh(true)
        setBill((await api.detail(bill.id)).data)
        setNeedsRefresh(false)
      } else {
        setBill(data)
        setMessage('Bill updated.')
      }
    })
  }

  if (!allowed) return <p role="alert">Billing access is restricted.</p>
  return <section className="billing">
    <h1>Billing and payments</h1>
    {message && <p role="status">{message}</p>}
    {error && <div role="alert" className="error">{error}
      <button className="secondary" disabled={busy} onClick={() => bill ? open(bill.id) : setFilter({ ...filter })}>Refresh</button>
    </div>}
    {needsRefresh && <p role="status">Refresh to see the current balance before recording another payment.</p>}
    {bill ? <BillDetail key={bill.id + '-' + bill.version} bill={bill} save={save} permissions={needsRefresh ? [] : user.permissions} busy={busy}
      close={() => { setBill(null); setList(null); setMessage(''); setError(''); setNeedsRefresh(false) }} /> : <>
      {user.permissions.includes('bills.create') && <NewBill create={create} busy={busy} />}
      {list && <Directory list={list} filter={filter} change={setFilter} open={open} busy={busy} />}
      {!list && !error && <p role="status">Loading bills…</p>}
    </>}
  </section>
}
