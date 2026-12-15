import { useEffect, useState } from 'react'
import { errorMessage } from '../../app/api.js'
import { useAuth } from '../../context/Auth.jsx'
import { listUsers } from './api.js'

export function StaffAccountChoice({ role }) {
  const { user } = useAuth()
  const allowed = user.permissions.includes('users.read')
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { data, meta } = await listUsers({ status: 'active', search, limit: 100 }, controller.signal)
        const accounts = data.filter(account => account.active && account.roles.some(item => item.name === role))
        if (!controller.signal.aborted) setResult({ accounts, more: meta.total > data.length })
      } catch (error) {
        if (!controller.signal.aborted) setResult({ error: errorMessage(error) })
      }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [allowed, search, role])

  if (!allowed) return <label>Active {role} account ID<input name="userId" required maxLength={36} /></label>
  return <>
    <label>Find account by email<input type="search" maxLength={254} value={search}
      onChange={event => { setResult(null); setSearch(event.target.value) }} /></label>
    <label>{role} account<select name="userId" required key={search}>
      <option value="">{!result ? 'Loading accounts' : result.accounts?.length ? 'Choose an account' : 'No matching accounts'}</option>
      {result?.accounts?.map(account => <option key={account.id} value={account.id}>{account.email}</option>)}
    </select></label>
    {result?.error && <p className="error" role="alert">{result.error}</p>}
    {result?.more && <p role="status">Search by email to narrow the first 100 active accounts.</p>}
    {!result?.more && result?.accounts?.length === 0 && <p role="status">Choose an active account with the {role} role in Users and roles.</p>}
  </>
}
