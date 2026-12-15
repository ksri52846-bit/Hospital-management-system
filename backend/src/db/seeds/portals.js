import { randomUUID } from 'node:crypto'
import { getIdentity } from '../../modules/users/repository.js'
import { insertDoctor } from '../../modules/scheduling/repository.js'
import { lockAssignedCare } from '../../modules/scheduling/clinical-scope.js'
import { ownsPrescribingEncounter } from '../../modules/clinical/prescription-scope.js'
import { insertPrescription } from '../../modules/pharmacy/repository.js'
import { validateSchedule } from '../../modules/theatre-emergency/service.js'
import { timeZone as reportingZone } from '../../modules/reports/service.js'

const procedures = [
  'Inguinal hernia repair', 'Lipoma excision', 'Gallbladder surgery', 'Umbilical hernia repair',
  'Excision of skin cyst', 'Scar revision', 'Lymph node biopsy', 'Incisional hernia repair',
  'Soft tissue biopsy', 'Removal of surgical hardware',
]

// Only attach the fixture to the unique existing portal login for each role.
// Never guess between accounts, change credentials or grant permissions.
async function portalUser(client, role, required) {
  const { rows } = await client.query(`
    SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
    WHERE r.name=$1 AND u.active AND NOT u.pending_staff_activation AND u.password_hash IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_id=u.id AND a.entity_type='users'
        AND a.reason='CAREPLUS_DEMO_V1') FOR SHARE OF u,r`, [role])
  if (rows.length !== 1) throw new Error('Ambiguous portal account')
  const user = await getIdentity(client, rows[0].id)
  if (user.roles.length !== 1 || !required.every(code => user.permissions.includes(code))) {
    throw new Error('Unexpected portal permissions')
  }
  return user.id
}

export async function seedPortals(client, add, log, zone) {
  const userId = await portalUser(client, 'Doctor', ['reports.read', 'appointments.read', 'records.create',
    'records.read', 'lab-orders.create', 'lab-orders.read', 'lab-tests.read', 'prescriptions.create',
    'prescriptions.read', 'surgeries.read'])
  const cashier = await portalUser(client, 'Billing Staff',
    ['reports.read', 'bills.read', 'bills.create', 'bills.update', 'bills.issue', 'bills.pay'])
  const { rows: patients } = await client.query(`
    SELECT p.id FROM patients p JOIN audit_logs a ON a.entity_id=p.id AND a.entity_type='patients'
    WHERE a.reason='CAREPLUS_DEMO_V1' AND a.action='demo.insert' AND p.archived_at IS NULL AND NOT p.provisional
    ORDER BY p.created_at DESC,p.id FOR SHARE OF p`)
  if (new Set(patients.map(p => p.id)).size !== 10 || patients.length !== 10) throw new Error('Missing demo patients')
  const { id: doctorId } = await insertDoctor(client, {
    userId, registrationNo: 'DEMO-GS-001', specialty: 'General Surgery',
  })
  await log('doctors', doctorId)
  const theatreId = await add('theatres', 'INSERT INTO theatres(name) VALUES($1)', ['Theatre 06 - General Surgery'])
  for (const [i, { id: patientId }] of patients.entries()) {
    const { rows: [{ visit, operation }] } = await client.query(`
      SELECT ((now() AT TIME ZONE $1)::date - $2::int + time '14:00') AT TIME ZONE $1 AS visit,
        ((now() AT TIME ZONE $3)::date + $2::int + 7 + time '09:30') AT TIME ZONE $3 AS operation`,
    [reportingZone, i + 1, zone])
    const slot = await add('doctor_slots', `INSERT INTO doctor_slots(doctor_id,starts_at,ends_at,created_at)
      VALUES($1,$2,$2::timestamptz+interval '30 minutes',$2::timestamptz-interval '1 day')`, [doctorId, visit])
    const appointmentId = await add('appointments', `INSERT INTO appointments(patient_id,slot_id,status,version,created_at,updated_at)
      VALUES($1,$2,'completed',3,$3::timestamptz-interval '2 hours',$3::timestamptz+interval '30 minutes')`,
    [patientId, slot, visit])
    if (!await lockAssignedCare(client, { patientId, doctorId, appointmentId }, userId)) throw new Error('Missing assignment')
    const recordId = await add('medical_records', `INSERT INTO medical_records(patient_id,doctor_id,appointment_id,notes,created_at)
      VALUES($1,$2,$3,$4,$5::timestamptz+interval '10 minutes')`,
    [patientId, doctorId, appointmentId, 'Surgical consultation for ' + procedures[i].toLowerCase() + '. Draft pending clinician review.', visit])
    await add('lab_orders', `INSERT INTO lab_orders(patient_id,doctor_id,medical_record_id,test_id,created_at)
      SELECT $1,$2,$3,id,$4::timestamptz+interval '20 minutes' FROM lab_tests WHERE code=$5`,
    [patientId, doctorId, recordId, visit, 'DEMO-LAB-' + String(i + 1).padStart(2, '0')])
    if (!await ownsPrescribingEncounter(client, { recordId, doctorId }, userId)) throw new Error('Missing encounter')
    const draft = await insertPrescription(client, { recordId, doctorId })
    await log('prescriptions', draft.id)

    const startsAt = operation.toISOString()
    const endsAt = new Date(operation.getTime() + 90 * 60000).toISOString()
    await validateSchedule(client, { theatreId, doctorId, startsAt, endsAt }, [])
    if ((await client.query(`SELECT 1 FROM surgeries WHERE patient_id=$1 AND status<>'cancelled'
      AND starts_at<$3 AND ends_at>$2`, [patientId, startsAt, endsAt])).rowCount) throw new Error('Patient conflict')
    await add('surgeries', `INSERT INTO surgeries(patient_id,theatre_id,doctor_id,procedure_name,starts_at,ends_at)
      VALUES($1,$2,$3,$4,$5,$6)`, [patientId, theatreId, doctorId, procedures[i], startsAt, endsAt])

    // Staff revenue is scoped by payment actor. Use only the demo method.
    const bill = await add('bills', `INSERT INTO bills(patient_id,status,version,created_at,issued_at)
      VALUES($1,'paid',4,$2::timestamptz+interval '35 minutes',$2::timestamptz+interval '40 minutes')`, [patientId, visit])
    await add('bill_items', 'INSERT INTO bill_items(bill_id,description,quantity,unit_price) VALUES($1,$2,1,$3)',
      [bill, 'General surgery consultation (demo)', 650 + 50 * (i % 4)])
    await add('payments', `INSERT INTO payments(bill_id,amount,method,idempotency_key,actor_id,created_at)
      SELECT bill_id,sum(quantity*unit_price),'demo',$2,$3,$4::timestamptz+interval '45 minutes'
      FROM bill_items WHERE bill_id=$1 GROUP BY bill_id`, [bill, randomUUID(), cashier, visit])
  }
}
