import { useEffect, useState } from 'react'
import { errorMessage } from '../../app/api.js'
import { list } from './api.js'

export function PatientChoice() {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    list('patients', { status: 'active', search }, controller.signal)
      .then(response => {
        if (!controller.signal.aborted) setResult({ search, data: response.data })
      })
      .catch(failure => { if (!controller.signal.aborted) setResult({ search, error: errorMessage(failure) }) })
    return () => controller.abort()
  }, [search])
  const current = result?.search === search ? result : null
  return <>
    <label className="field">Find patient<input value={search} maxLength={160} onChange={event => setSearch(event.target.value)} /></label>
    <label className="field">Patient<select key={search} name="patientId" required>
      <option value="">{!current ? 'Loading patients' : current.data?.length ? 'Select a patient' : 'No matching patients'}</option>
      {current?.data?.map(patient => <option key={patient.id} value={patient.id}>{patient.fullName} · {patient.patientNo}</option>)}
    </select></label>
    {current?.error && <p className="error" role="alert">{current.error}</p>}
  </>
}
