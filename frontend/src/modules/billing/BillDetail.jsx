import { useRef, useState } from 'react'

function Draft({ bill, save, canIssue }) {
  const [item, setItem] = useState(null)
  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    const data = { ...fields, quantity: Number(fields.quantity), version: bill.version }
    if (item) data.itemId = item.id
    save(item ? '' : '/items', data, item ? 'PATCH' : 'POST')
  }
  return <>
    <form key={item?.id ?? 'new'} className="billing-row" onSubmit={submit}>
      <label>Description<input name="description" defaultValue={item?.description} required maxLength={160} /></label>
      <label>Quantity<input type="number" name="quantity" defaultValue={item?.quantity ?? 1} min="1" max="999999" required /></label>
      <label>Unit price<input name="unitPrice" inputMode="decimal" defaultValue={item?.unitPrice} placeholder="0.00" required pattern="[0-9]{1,10}[.][0-9]{2}" /></label>
      <button className="secondary">{item ? 'Save changes' : 'Add item'}</button>
      {item && <button type="button" className="quiet" onClick={() => setItem(null)}>Cancel</button>}
    </form>
    {!!bill.items.length && <div className="billing-row">
      <label>Edit a draft item<select value={item?.id ?? ''} onChange={event => setItem(bill.items.find(i => i.id === event.target.value))}>
        <option value="">Choose an item</option>
        {bill.items.map((line, index) => <option key={line.id} value={line.id}>{index + 1}. {line.description}</option>)}
      </select></label>
      {canIssue && <Issue bill={bill} save={save} disabled={!!item} />}
    </div>}
  </>
}

function Issue({ bill, save, disabled }) {
  return <button className="primary" disabled={disabled}
    onClick={() => save('/actions', { action: 'issue', version: bill.version })}>Issue bill</button>
}

function Payment({ bill, save }) {
  const attempt = useRef(null)
  function pay(event) {
    event.preventDefault()
    const { amount, method } = Object.fromEntries(new FormData(event.currentTarget))
    if (attempt.current?.amount !== amount || attempt.current?.method !== method) {
      attempt.current = { amount, method, idempotencyKey: crypto.randomUUID() }
    }
    save('/payments', attempt.current)
  }
  return <form className="billing-row" onSubmit={pay}>
    <label>Payment amount<input name="amount" inputMode="decimal" defaultValue={bill.balance} pattern="[0-9]{1,10}[.][0-9]{2}" required /></label>
    <label>Method<select name="method"><option value="demo">Demo</option><option value="cash">Cash</option></select></label>
    <button className="primary">Record payment</button>
  </form>
}

export function BillDetail({ bill, busy, save, close, permissions }) {
  const can = action => permissions.includes('bills.' + action)
  return <fieldset className="panel billing-detail" disabled={busy}>
    <div className="heading"><h2>{bill.billNo}</h2><button className="secondary" onClick={close}>Back to bills</button></div>
    <div>Patient {bill.patientNo} · <strong>{bill.status}</strong>
      {bill.issuedAt && ' · Issued ' + new Date(bill.issuedAt).toLocaleString()}</div>
    <div className="table-scroll" role="region" tabIndex={0} aria-label="Charges"><table aria-label="Bill items">
      <thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead>
      <tbody>{bill.items.map(item => <tr key={item.id}><td>{item.description}</td><td>{item.quantity}</td>
        <td>{item.unitPrice}</td><td>{item.amount}</td></tr>)}</tbody>
    </table></div>
    {!bill.items.length && <p>No items yet.</p>}
    <strong>Total {bill.total} · Paid {bill.paid} · Balance {bill.balance}</strong>
    {bill.status === 'draft' && can('update') && <Draft bill={bill} save={save} canIssue={can('issue')} />}
    {bill.status === 'draft' && !can('update') && can('issue') && bill.items.length > 0 && <Issue bill={bill} save={save} />}
    {bill.status === 'issued' && can('pay') && <Payment bill={bill} save={save} />}
    {bill.status === 'paid' && can('reconcile') && <button className="primary"
      onClick={() => save('/actions', { action: 'reconcile', version: bill.version })}>Reconcile bill</button>}
    {!!bill.receipts.length && <h3>Payment receipts</h3>}
    {bill.receipts.map(receipt => <article className="receipt" key={receipt.id}>
      <strong>{receipt.amount} · {receipt.method}</strong> · {new Date(receipt.createdAt).toLocaleString()}
      <div>Receipt {receipt.id}</div>
    </article>)}
  </fieldset>
}
