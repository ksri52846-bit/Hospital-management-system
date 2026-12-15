const resources = {
  records: {
    table: 'medical_records',
    summary: 'r.signed_at AS "signedAt"',
    fields: `r.notes, r.signed_at AS "signedAt", r.released_at AS "releasedAt",
      CASE WHEN $2 AND d.user_id = $1 THEN r.appointment_id END AS "appointmentId",
      CASE WHEN $2 AND d.user_id = $1 THEN r.previous_record_id END AS "previousRecordId",
      CASE WHEN $2 AND d.user_id = $1 THEN r.amendment_reason END AS "amendmentReason"`,
  },
  'lab-orders': {
    table: 'lab_orders',
    join: 'JOIN lab_tests t ON t.id = r.test_id',
    summary: 't.name AS "testName"',
    fields: `t.name AS "testName", r.test_id AS "testId",
      CASE WHEN $2 AND d.user_id = $1 THEN r.medical_record_id END AS "medicalRecordId",
      CASE WHEN r.status = 'released' THEN r.result END AS result,
      CASE WHEN r.status = 'released' THEN r.unit END AS unit, r.released_at AS "releasedAt"`,
  },
}
const base = 'r.id, r.patient_id AS "patientId", r.doctor_id AS "doctorId", r.status, r.version, r.created_at AS "createdAt"'
const actor = identity => [identity.id, identity.roles.includes('Doctor'), identity.roles.includes('Patient')]

function scope(resource, relatedJoin = '') {
  const { table, join = '' } = resources[resource]
  return `FROM ${table} r JOIN doctors d ON d.id = r.doctor_id JOIN patients p ON p.id = r.patient_id ${join} ${relatedJoin}
    WHERE (($2 AND d.user_id = $1) OR ($3 AND p.user_id = $1 AND r.status = 'released'))`
}

export async function list(client, resource, identity, { page, limit, search, status }) {
  const where = `${scope(resource)} AND ($4 = 'all' OR r.status = $4) AND strpos(r.id::text, $5) > 0`
  const values = [...actor(identity), status, search]
  const { rows: [count] } = await client.query(`SELECT count(*) AS total ${where}`, values)
  const { rows } = await client.query(
    `SELECT ${base}, ${resources[resource].summary} ${where}
       ORDER BY r.created_at DESC, r.id LIMIT $6 OFFSET $7`, [...values, limit, (page - 1) * limit],
  )
  return { data: rows, meta: { page, limit, total: Number(count.total) } }
}

export async function detail(client, resource, identity, id, lock = false) {
  const values = lock ? [identity.id, true, false, id] : [...actor(identity), id]
  const { rows } = await client.query(
    `SELECT ${base}, ${resources[resource].fields} ${scope(resource)} AND r.id = $4
       ${lock ? 'FOR UPDATE OF r' : ''}`, values,
  )
  return rows[0]
}

export async function insertRecord(client, input) {
  const { rows: [row] } = await client.query(
    `INSERT INTO medical_records(patient_id, doctor_id, appointment_id, notes, previous_record_id, amendment_reason)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [input.patientId, input.doctorId, input.appointmentId, input.notes, input.previousRecordId, input.reason],
  )
  return row.id
}

export const updateNotes = (client, id, notes) =>
  client.query('UPDATE medical_records SET notes = $2, version = version + 1 WHERE id = $1', [id, notes])

export function advance(client, id, action) {
  const sql = action === 'sign'
    ? "UPDATE medical_records SET status = 'signed', signed_at = now(), version = version + 1 WHERE id = $1"
    : "UPDATE medical_records SET status = 'released', released_at = now(), version = version + 1 WHERE id = $1"
  return client.query(sql, [id])
}

export async function insertOrder(client, input) {
  const { rows } = await client.query(
    `INSERT INTO lab_orders(patient_id, doctor_id, test_id, medical_record_id)
     SELECT $1, $2, id, $4 FROM lab_tests WHERE id = $3 RETURNING id`,
    [input.patientId, input.doctorId, input.testId, input.medicalRecordId],
  )
  return rows[0]?.id
}

export async function files(client, identity, id) {
  const { rows } = await client.query(
    `SELECT f.id, f.mime_type AS "mimeType", f.size_bytes AS "sizeBytes", f.scan_status AS "scanStatus"
      ${scope('records', 'JOIN record_files f ON f.record_id = r.id')}
      AND r.id = $4 AND (($2 AND d.user_id = $1) OR (f.scan_status = 'clean' AND f.released_at IS NOT NULL))
      ORDER BY f.id LIMIT 100`, [...actor(identity), id],
  )
  return rows
}

export async function releasedResults(client, identity, record) {
  const { rows } = await client.query(
    `SELECT r.id, t.name AS "testName", r.result, r.unit ${scope('lab-orders')}
     AND r.medical_record_id = $4 AND r.status = 'released' AND r.patient_id = $5 AND r.doctor_id = $6
     ORDER BY r.released_at DESC, r.id LIMIT 100`, [...actor(identity), record.id, record.patientId, record.doctorId],
  )
  return rows
}

export async function catalog(client) {
  return (await client.query('SELECT id, code, name, price FROM lab_tests ORDER BY code LIMIT 100')).rows
}
