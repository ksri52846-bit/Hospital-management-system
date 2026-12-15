import { useState } from 'react'
import { Dialog } from '../../components/Dialog.jsx'
import { errorMessage } from '../../app/api.js'
import { assignRoles, changeStatus, createUser, editUser } from './api.js'

const titles = { create: 'Add staff account', edit: 'Edit staff email', permissions: 'Manage permissions', activate: 'Activate account', deactivate: 'Deactivate account' }
export function UserDialog({ selection, roles, canAssign, assignBeforeActivation, close, saved }) {
  const { mode, account } = selection
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const assignment = mode === 'permissions' && canAssign
  const lifecycle = mode === 'activate' || mode === 'deactivate'
  const needsRole = mode === 'activate' && !account.roles.length
  const firstActivation = mode === 'activate' && account.pendingRegistration
  async function submit(event) {
    event.preventDefault()
    if (busy || needsRole || (mode === 'permissions' && !assignment)) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (mode === 'create') await createUser({ email: fields.get('email') })
      else if (mode === 'edit') await editUser(account.id, { email: fields.get('email'), version: account.version })
      else if (assignment) {
        const { data } = await assignRoles(account.id, fields.getAll('roles'), account.version)
        saved(mode, data)
        return
      }
      else await changeStatus(account.id, { action: mode, version: account.version,
        ...(mode === 'deactivate' ? { reason: fields.get('reason') } : {}),
      })
      saved(mode)
    } catch (failure) {
      setError(assignment && failure.response?.status === 409
        ? 'Another administrator changed this account. Refresh the page and review the current roles before saving again.'
        : errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }
  return <Dialog title={titles[mode]} close={() => { if (!busy) close() }}>
    <form onSubmit={submit}>
      {['create', 'edit'].includes(mode) && <label>Email address<input name="email" type="email" required maxLength={254} defaultValue={account?.email} /></label>}
      {mode === 'create' && <p>Assign a role before activation. Staff records do not provide sign-in access.</p>}
      {mode === 'permissions' && <fieldset><legend>{account.email}</legend>
        {(assignment ? roles.filter(role => role.name !== 'Patient') : account.roles).map(role => <div className="role" key={role.id}>
          {assignment ? <label className="check"><input type="checkbox" name="roles" value={role.id} defaultChecked={account.roles.some(current => current.id === role.id)} />{role.name}</label> : <strong>{role.name}</strong>}
          <small>{role.permissions.join(', ') || 'No access administration permissions'}</small>
        </div>)}
        {!assignment && !account.roles.length && <p>No roles assigned.</p>}
      </fieldset>}
      {lifecycle && <p>Confirm this change for <strong>{account.email}</strong>.</p>}
      {needsRole && <p>Assign an approved staff role before activating this account.</p>}
      {firstActivation && !needsRole && <p>Verify the staff member before activation.</p>}
      {mode === 'deactivate' && <label>Reason<select name="reason" defaultValue="" required>
        <option value="" disabled>Select a reason</option><option value="employment_ended">Employment ended</option><option value="access_suspended">Access suspended</option><option value="account_created_in_error">Account created in error</option>
      </select></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="secondary" type="button" onClick={close} disabled={busy}>{mode === 'permissions' && !assignment ? 'Close' : 'Cancel'}</button>
        {needsRole && canAssign && <button className="primary" type="button" onClick={assignBeforeActivation}>Assign roles</button>}
        {!needsRole && (mode !== 'permissions' || assignment) && <button className={mode === 'deactivate' ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving…' : lifecycle ? titles[mode] : 'Save changes'}</button>}
      </div>
    </form>
  </Dialog>
}
