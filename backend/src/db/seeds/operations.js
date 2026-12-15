import { insertProvisionalPatient } from '../../modules/scheduling/repository.js'
import { insertCase } from '../../modules/theatre-emergency/emergency-repository.js'
import { first } from '../../modules/theatre-emergency/repository.js'
import { validateSchedule } from '../../modules/theatre-emergency/service.js'

const procedures = [
  ['Orthopedics', 'Knee arthroscopy'],
  ['Ophthalmology', 'Cataract surgery'],
  ['ENT', 'Septoplasty'],
  ['Urology', 'Cystoscopy'],
  ['Dermatology', 'Skin lesion excision'],
]

// The demo runner holds the shared operations lock for the entire transaction.
export async function seedOperations(client, add, log, timeZone) {
  for (const [index, [specialty, procedure]] of procedures.entries()) {
    const encounter = await first(client, `
      SELECT p.id AS patient, d.id AS doctor,
        ((now() AT TIME ZONE $2)::date + $3::int + time '10:00') AT TIME ZONE $2 AS start
      FROM medical_records m JOIN doctors d ON d.id=m.doctor_id JOIN patients p ON p.id=m.patient_id
      JOIN audit_logs a ON a.entity_id=m.id AND a.entity_type='medical_records'
      WHERE a.reason='CAREPLUS_DEMO_V1' AND a.action='demo.insert'
        AND d.specialty=$1 AND p.archived_at IS NULL
      ORDER BY m.id LIMIT 1 FOR SHARE OF p,d`, [specialty, timeZone, index + 1])
    if (!encounter) throw new Error('Missing demo encounter')
    const theatreId = await add('theatres', 'INSERT INTO theatres(name) VALUES($1)',
      ['Theatre 0' + (index + 1) + ' - ' + specialty])
    const startsAt = encounter.start.toISOString()
    const endsAt = new Date(encounter.start.getTime() + 90 * 60000).toISOString()
    await validateSchedule(client, { theatreId, doctorId: encounter.doctor, startsAt, endsAt }, [])
    await add('surgeries', `INSERT INTO surgeries(patient_id,theatre_id,doctor_id,procedure_name,starts_at,ends_at)
      VALUES($1,$2,$3,$4,$5,$6)`, [encounter.patient, theatreId, encounter.doctor, procedure, startsAt, endsAt])

    const patient = await insertProvisionalPatient(client)
    await log('patients', patient.id)
    const intake = await insertCase(client, patient.id)
    await log('emergency_cases', intake.id)
  }
}
