import { useEffect, useState } from 'react'
import { errorMessage } from '../../app/api.js'
import { list } from './api.js'

export function StaffChoice({ initialDoctor, team = false }) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const requests = [list('doctors', { search, status: 'available' }, controller.signal)]
    if (team) requests.push(list('nurses', { search }, controller.signal))
    Promise.all(requests).then(([doctors, nurses]) => {
      if (controller.signal.aborted) return
      const options = doctors.data.map(doctor => ({
        id: team ? doctor.userId : doctor.id, label: doctor.registrationNo + ' · ' + doctor.specialty,
      }))
      if (nurses) options.push(...nurses.data.map(nurse => ({
        id: nurse.userId, label: nurse.registrationNo + ' · Nurse',
      })))
      const unique = new Map(options.filter(option => option.id).map(option => [option.id, option]))
      setResult({ search, options: [...unique.values()] })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ search, error: errorMessage(error) })
    })
    return () => controller.abort()
  }, [search, team])
  const current = result?.search === search ? result : null
  return <>
    <label>Search by registration<input value={search} maxLength={160} onChange={event => setSearch(event.target.value)} /></label>
    <label>{team ? 'Team member' : 'Lead doctor'}
      <select name={team ? 'userId' : 'doctorId'} required defaultValue={initialDoctor ?? ''}>
        <option value="">{current?.options?.length ? 'Select a clinician' : 'No matching clinicians'}</option>
        {initialDoctor && <option value={initialDoctor}>Keep the assigned doctor</option>}
        {current?.options?.filter(option => option.id !== initialDoctor).map(option =>
          <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
    {!current && <p role="status">Loading clinicians…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
  </>
}
