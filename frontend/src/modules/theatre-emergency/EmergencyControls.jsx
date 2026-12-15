import { useEffect, useState } from 'react'
import { errorMessage } from '../../app/api.js'
import { PatientChoice } from '../scheduling/PatientChoice.jsx'
import { list } from './api.js'
import { StaffChoice } from './StaffChoice.jsx'

export const emergencyStatuses = ['registered', 'triaged', 'admission_requested', 'transferred', 'closed']

export function EmergencyIntake({ submit, busy }) {
  const [unidentified, setUnidentified] = useState(false)
  return <form className="stack" onSubmit={event => {
    event.preventDefault()
    const patientId = new FormData(event.currentTarget).get('patientId')
    submit('emergency-cases', unidentified ? {} : { patientId })
  }}>
    <label className="check-option"><input type="checkbox" checked={unidentified}
      onChange={event => setUnidentified(event.target.checked)} /> Patient identity unavailable</label>
    {!unidentified && <PatientChoice />}
    <button disabled={busy}>Register case</button>
  </form>
}

function useDirectory(path, params) {
  const search = params?.search
  const status = params?.status
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    list(path, { ...(search !== undefined ? { search } : {}), ...(status ? { status } : {}) }, controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult({ path, search, data })
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ path, search, error: errorMessage(error) })
      })
    return () => controller.abort()
  }, [path, search, status])
  return result?.path === path && result?.search === search ? result : null
}

function NurseChoice({ assigned = [], remove }) {
  const [search, setSearch] = useState('')
  const result = useDirectory('nurses', { search })
  const options = (result?.data ?? []).filter(nurse => assigned.includes(nurse.id) === remove)
  return <>
    <label>Find nurse by registration<input value={search} maxLength={160} onChange={event => setSearch(event.target.value)} /></label>
    <label>Nurse<select name="nurseId" required defaultValue="">
      <option value="">Select a nurse</option>
      {options.map(nurse => <option key={nurse.id} value={nurse.id}>{nurse.registrationNo}</option>)}
    </select></label>
    {result?.error && <p role="alert">{result.error}</p>}
  </>
}

function BedChoice() {
  const [search, setSearch] = useState('')
  const [ward, setWard] = useState('')
  const wards = useDirectory('wards', { search, status: 'active' })
  const beds = useDirectory(ward ? 'wards/' + ward : null)
  return <>
    <label>Find ward<input value={search} maxLength={160} onChange={event => setSearch(event.target.value)} /></label>
    <label>Ward<select value={ward} onChange={event => setWard(event.target.value)} required>
      <option value="">Select a ward</option>
      {wards?.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Available bed<select key={ward} name="bedId" required defaultValue="">
      <option value="">Select a bed</option>
      {beds?.data?.bedList.filter(bed => bed.available).map(bed => <option key={bed.id} value={bed.id}>{bed.bedNo}</option>)}
    </select></label>
    {(wards?.error || beds?.error) && <p role="alert">{wards?.error || beds?.error}</p>}
  </>
}

const labels = {
  set_doctor: 'Assign doctor', add_nurse: 'Assign nurse', remove_nurse: 'Remove nurse',
  triage: 'Record triage', update: 'Update triage', request_admission: 'Request Ward admission',
  transfer: 'Allocate bed and transfer', close: 'Close case',
}
const permissions = { set_doctor: 'assign', add_nurse: 'assign', remove_nurse: 'assign' }
const actions = {
  registered: ['set_doctor', 'add_nurse', 'remove_nurse', 'triage'],
  triaged: ['add_nurse', 'remove_nurse', 'update', 'request_admission', 'close'],
  admission_requested: ['transfer'],
}

export function EmergencyControls({ row, can, submit, busy }) {
  const [operation, setOperation] = useState('')
  const path = 'emergency-cases/' + row.id
  const detail = useDirectory(operation === 'update' ? path : null)
  const options = (actions[row.status] ?? []).filter(action => can('emergency-cases.' + (permissions[action] ?? action)))
  if (!options.length) return null
  const clinical = operation === 'triage' || operation === 'update'
  const reason = operation === 'request_admission' || operation === 'close'
  function save(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (clinical) fields.acuity = Number(fields.acuity)
    const data = { ...fields, version: row.version }
    if (operation === 'update') submit(path, data, 'PATCH')
    else submit(path + '/actions', { ...data, action: operation })
  }

  return <section className="stack" aria-label="Emergency case controls">
    <label>Action<select value={operation} onChange={event => setOperation(event.target.value)}>
      <option value="">Select an action</option>
      {options.map(action => <option key={action} value={action}>{labels[action]}</option>)}
    </select></label>
    {operation && <form className="stack" key={operation} onSubmit={save}>
      {operation === 'set_doctor' && <StaffChoice />}
      {['add_nurse', 'remove_nurse'].includes(operation) && <NurseChoice assigned={row.nurseIds} remove={operation === 'remove_nurse'} />}
      {operation === 'transfer' && <BedChoice />}
      {reason && <label>Reason<input name="reason" required maxLength={160} /></label>}
      {clinical && <>
        <label>Clinician-assigned acuity<select name="acuity" required defaultValue={row.acuity ?? ''}>
          <option value="">Select a level</option>
          {[1, 2, 3, 4, 5].map(level => <option key={level} value={level}>{level}</option>)}
        </select></label>
        {operation === 'triage' && <label>Case notes<textarea name="notes" maxLength={2000} /></label>}
        {operation === 'update' && detail?.data && <label>Case notes<textarea name="notes" maxLength={2000}
          defaultValue={detail.data.notes ?? ''} /></label>}
        {detail?.error && <p role="alert">{detail.error}</p>}
      </>}
      <button disabled={busy || (operation === 'update' && !detail?.data)}>{labels[operation]}</button>
    </form>}
  </section>
}
