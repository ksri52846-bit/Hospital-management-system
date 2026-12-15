import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createPool, transaction } from '../../config/database.js'
import { readEnvironment, readMigrationDatabaseUrl } from '../../config/environment.js'
import { audit } from '../../middleware/audit.js'
import { hashPassword } from '../../modules/authentication/credentials.js'
import { insertUser, lockAdminChanges } from '../../modules/users/repository.js'
import { seedOperations } from './operations.js'
import { seedPortals } from './portals.js'

const patients = ['Meera Rao','Arun Bose','Leela Nair','Dev Malik','Isha Sen','Ravi Roy','Tara Kapoor','Kabir Jain','Priya Das','Neil Shah']
const doctors = ['Nila Anand','Kiran Batra','Veena Paul','Sahil Dutt','Anita Lall','Varun Sethi','Sara Pinto','Amit Kumar','Reva Menon','Vivek Bose']
const nurses = ['Rita Pal','Suraj Dev','Anu Bedi','Rohan Lal','Mira Sinha','Arav Gill','Pia George','Nikhil Joshi','Diya Patel','Alok Rai']
const specialties = ['General Medicine','Cardiology','Orthopedics','Neurology','Dermatology','Pulmonology','Gastroenterology','Ophthalmology','Urology','ENT']
const tests = ['Complete blood count','Lipid panel','Vitamin D','Vitamin B12','Ferritin','C-reactive protein','Liver panel','Blood glucose','Renal panel','Thyroid panel']
const medicines = [
  ['Paracetamol','Analgesic'], ['Amlodipine','Antihypertensive'], ['Calcium carbonate','Supplement'],
  ['Cyanocobalamin','Vitamin'], ['Calamine lotion','Topical'], ['Saline nasal spray','Nasal care'],
  ['Pantoprazole','Gastrointestinal'], ['Artificial tears','Ophthalmic'], ['Oral rehydration salts','Electrolytes'],
  ['Cetirizine','Antihistamine'],
]
const operations = process.argv.includes('--operations')
const portals = process.argv.includes('--portals')
const reason = portals ? 'CAREPLUS_PORTALS_V1' : operations ? 'CAREPLUS_OPERATIONS_V1' : 'CAREPLUS_DEMO_V1'

function localDatabase(value, role) {
  const url = new URL(value)
  if (url.hostname !== '127.0.0.1' || url.port !== '5432' || url.pathname !== '/careplus_dev' ||
      url.username !== role || url.search || url.hash) throw new Error('Unexpected database')
}

async function seedDemo() {
  const settings = readEnvironment(process.env)
  if (settings.NODE_ENV !== 'development' || process.env.SYNTHETIC_SEED !== 'yes') throw new Error('Development only')
  const env = process.env.MIGRATION_DATABASE_URL ? process.env :
    parseEnv(readFileSync(new URL('../../../.env.postgres-migration', import.meta.url), 'utf8'))
  if (env.NODE_ENV && env.NODE_ENV !== 'development') throw new Error('Development only')
  const url = readMigrationDatabaseUrl(env)
  localDatabase(settings.DATABASE_URL, 'careplus_app')
  localDatabase(url, 'careplus_owner')
  const pool = createPool(url)
  try {
    return await transaction(pool, async client => {
      await lockAdminChanges(client)
      const query = (sql, args) => client.query(sql, args)
      const existing = await query('SELECT 1 FROM audit_logs WHERE reason=$1 AND action=$2', [reason, 'demo.complete'])
      if (existing.rowCount) return false
      const requestId = randomUUID()
      const log = (entity, entityId, actorId) => audit(client, {
        action: 'demo.insert', requestId, reason, entity, entityId, actorId,
      })
      async function add(entity, sql, args, actorId) {
        const { rows: [{ id }] } = await query(sql + ' RETURNING id', args)
        await log(entity, id, actorId)
        return id
      }
      if (portals || operations) {
        if (portals && operations) throw new Error('Select one demo workflow')
        if (portals) await seedPortals(client, add, log, settings.HOSPITAL_TIME_ZONE)
        else await seedOperations(client, add, log, settings.HOSPITAL_TIME_ZONE)
        await audit(client, { action: 'demo.complete', entity: 'seed', requestId, reason })
        return true
      }
      async function staff(name, role, key) {
        const email = 'careplus.demo.' + key + '@example.invalid'
        const password = randomBytes(54).toString('base64url')
        const user = await insertUser(client, email, await hashPassword(password, settings), true, { fullName: name })
        if (!user) throw new Error('Duplicate sample identity')
        await log('users', user.id)
        await add('user_roles', 'INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE name=$2', [user.id, role])
        return user.id
      }
      const pharmacy = await staff('Sonia Iyer', 'Pharmacist', 'stock')
      const billing = await staff('Manav Desai', 'Billing Staff', 'billing')
      for (const [i, name] of patients.entries()) {
        const key = String(i + 1).padStart(2, '0')
        const specialty = specialties[i]
        const clinician = await staff(doctors[i], 'Doctor', 'doctor' + key)
        const nurseUser = await staff(nurses[i], 'Nurse', 'nurse' + key)
        const { rows: [{ visit }] } = await query(`SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date
          - $1::int + time '10:00') AT TIME ZONE 'Asia/Kolkata' AS visit`, [i + 1])
        const patient = await add('patients', `INSERT INTO patients(full_name,birth_date,gender,phone,created_at)
          VALUES($1,$2,$3,$4,$5::timestamptz - interval '1 day')`,
        [name, (1960 + i * 4) + '-' + key + '-15', i % 2 ? 'Male' : 'Female', '+120255501' + key, visit])
        const doctor = await add('doctors', 'INSERT INTO doctors(user_id,registration_no,specialty) VALUES($1,$2,$3)',
          [clinician, 'DEMO-MD-' + key, specialty])
        const slot = await add('doctor_slots', `INSERT INTO doctor_slots(doctor_id,starts_at,ends_at,created_at)
          VALUES($1,$2,$2::timestamptz + interval '30 minutes',$2::timestamptz - interval '2 days')`, [doctor, visit])
        const appointment = await add('appointments', `INSERT INTO appointments(patient_id,slot_id,status,version,created_at,updated_at)
          VALUES($1,$2,'completed',3,$3::timestamptz - interval '23 hours',$3::timestamptz + interval '30 minutes')`, [patient, slot, visit])
        const record = await add('medical_records', `INSERT INTO medical_records(patient_id,doctor_id,appointment_id,notes,created_at)
          VALUES($1,$2,$3,$4,$5::timestamptz + interval '10 minutes')`,
        [patient, doctor, appointment, specialty + ' consultation. Intake history recorded for review.', visit], clinician)
        const test = await add('lab_tests', 'INSERT INTO lab_tests(code,name,price) VALUES($1,$2,$3)',
          ['DEMO-LAB-' + key, tests[i], 250 + i * 35])
        await add('lab_orders', `INSERT INTO lab_orders(patient_id,doctor_id,test_id,medical_record_id,created_at)
          VALUES($1,$2,$3,$4,$5::timestamptz + interval '20 minutes')`, [patient, doctor, test, record, visit], clinician)
        const medicine = await add('medicines', `INSERT INTO medicines(sku,name,category,reorder_level,unit_price,version)
          VALUES($1,$2,$3,15,$4,2)`, ['DEMO-RX-' + key, ...medicines[i], 12 + i * 5], pharmacy)
        const quantity = 40 + i * 10
        const batch = await add('medicine_batches', `INSERT INTO medicine_batches(medicine_id,batch_no,expiry_date,quantity)
          VALUES($1,$2,current_date + $3::int,$4)`, [medicine, 'CP-LOT-' + key, 365 + i * 30, quantity], pharmacy)
        await add('stock_movements', `INSERT INTO stock_movements(batch_id,delta,reason,actor_user_id)
          VALUES($1,$2,'receipt',$3)`, [batch, quantity, pharmacy], pharmacy)
        const ward = await add('wards', 'INSERT INTO wards(name,type) VALUES($1,$2)', [specialty + ' Pavilion ' + key, specialty])
        const bed = await add('beds', 'INSERT INTO beds(ward_id,bed_no) VALUES($1,$2)', [ward, 'A-' + key])
        await add('admissions', `INSERT INTO admissions(patient_id,bed_id,admitted_at)
          VALUES($1,$2,$3::timestamptz + interval '1 hour')`, [patient, bed, visit])
        const nurse = await add('nurses', `INSERT INTO nurses(user_id,registration_no,duty_status) VALUES($1,$2,'on_shift')`,
          [nurseUser, 'DEMO-RN-' + key])
        await add('nurse_shifts', `INSERT INTO nurse_shifts(nurse_id,ward_id,starts_at,ends_at)
          VALUES($1,$2,date_trunc('hour',now()),date_trunc('hour',now()) + interval '8 hours')`, [nurse, ward])
        const bill = await add('bills', `INSERT INTO bills(patient_id,status,version,issued_at,created_at)
          VALUES($1,'paid',4,$2::timestamptz + interval '45 minutes',$2::timestamptz + interval '35 minutes')`, [patient, visit], billing)
        await add('bill_items', 'INSERT INTO bill_items(bill_id,description,quantity,unit_price) VALUES($1,$2,1,$3)',
          [bill, specialty + ' consultation', 500 + i * 50], billing)
        await add('payments', `INSERT INTO payments(bill_id,amount,method,idempotency_key,actor_id,created_at)
          SELECT bill_id,sum(quantity*unit_price),'demo',$2,$3,$4::timestamptz + interval '50 minutes'
          FROM bill_items WHERE bill_id=$1 GROUP BY bill_id`, [bill, randomUUID(), billing, visit], billing)
      }
      await audit(client, { action: 'demo.complete', entity: 'seed', requestId, reason })
      return true
    })
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  try {
    const created = await seedDemo()
    const message = operations ? 'Inserted five theatres, surgeries and emergency intakes.' : 'Inserted ten linked cases and 22 staff accounts.'
    console.log(created ? (portals ? 'Inserted ten linked portal cases.' : message) : 'Demo already seeded. No changes.')
  } catch (error) {
    console.error('Demo seed failed. Check development settings, migration access and sample conflicts.', error.code ?? '')
    process.exitCode = 1
  }
}
