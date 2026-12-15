import { isAdmin } from '../authentication/admin.js'

const resources = {
  patients: {
    from: 'patients r',
    fields: 'r.patient_no AS "patientNo", r.full_name AS "fullName", r.archived_at AS "archivedAt"',
    status: "CASE WHEN r.archived_at IS NULL THEN 'active' ELSE 'archived' END",
    search: "lower(r.full_name || ' ' || r.patient_no)",
    counts: "'total', count(*)",
  },
  doctors: {
    from: 'doctors r JOIN users u ON u.id = r.user_id',
    fields: 'r.registration_no AS "registrationNo", r.specialty, r.availability',
    status: 'r.availability',
    search: "lower(coalesce(u.full_name, '') || ' ' || r.registration_no || ' ' || r.specialty)",
    counts: "'total', count(*), 'available', count(*) FILTER (WHERE r.availability = 'available'), 'onLeave', count(*) FILTER (WHERE r.availability = 'on_leave')",
  },
  appointments: {
    from: 'appointments r JOIN patients p ON p.id = r.patient_id JOIN doctor_slots s ON s.id = r.slot_id JOIN doctors d ON d.id = s.doctor_id',
    fields: 'r.status, s.starts_at AS "startsAt", s.ends_at AS "endsAt", d.specialty, d.id AS "doctorId", r.slot_id AS "slotId"',
    status: 'r.status',
    search: 'lower(d.specialty)',
    counts: "'today', count(*) FILTER (WHERE (s.starts_at AT TIME ZONE $6)::date = (now() AT TIME ZONE $6)::date AND r.status <> 'cancelled'), 'upcoming', count(*) FILTER (WHERE s.starts_at > now() AND r.status = 'booked'), 'completed', count(*) FILTER (WHERE r.status = 'completed')",
  },
}

function scope(resource, identity) {
  const has = role => identity.roles.includes(role)
  if (resource === 'doctors') return { where: 'TRUE', fields: has('Hospital Administrator') ? ', r.user_id AS "userId"' : '' }
  if (resource === 'patients') {
    if (has('Receptionist')) return { where: 'TRUE', fields: ', r.birth_date::text AS "birthDate", r.gender, r.phone' }
    if (has('Hospital Administrator') || has('Billing Staff') || isAdmin(identity)) return { where: 'TRUE', fields: '' }
    return { where: 'r.user_id = $1', fields: ', r.birth_date::text AS "birthDate", r.gender, r.phone' }
  }
  if (has('Receptionist') || isAdmin(identity)) return { where: 'TRUE', fields: ', p.full_name AS "patientName", p.id AS "patientId"', search: "lower(d.specialty || ' ' || p.full_name || ' ' || p.patient_no)" }
  if (has('Hospital Administrator')) return { where: 'TRUE', fields: '' }
  if (has('Doctor')) return {
    where: has('Patient') ? '(d.user_id = $1 OR p.user_id = $1)' : 'd.user_id = $1',
    fields: identity.permissions.includes('records.create')
      ? `, CASE WHEN d.user_id = $1 AND r.status IN ('checked_in', 'completed') THEN p.id END AS "patientId"`
      : '',
  }
  return { where: 'p.user_id = $1', fields: '' }
}

export const one = async (client, sql, values) => (await client.query(sql, values)).rows[0]

export function read(client, resource, identity, id) {
  const config = resources[resource]
  const policy = scope(resource, identity)
  return one(client, `SELECT r.id, r.version, ${config.fields}${policy.fields}
    FROM ${config.from} WHERE $1::uuid IS NOT NULL AND (${policy.where}) AND r.id = $2`, [identity.id, id])
}

export async function list(client, resource, identity, { page, limit, status, search, sort, order }, timeZone) {
  const config = resources[resource]
  const policy = scope(resource, identity)
  const directoryFields = resource === 'doctors' ? ', u.full_name AS "doctorName"'
    : resource === 'patients' && policy.fields ? ', r.created_at AS "registeredAt"' : ''
  const scoped = `FROM ${config.from} WHERE $1::uuid IS NOT NULL AND (${policy.where})`
  const filter = `${scoped} AND ($2 = 'all' OR ${config.status} = $2)
    AND ($3 = '' OR position($3 IN ${policy.search ?? config.search}) > 0)`
  const sortField = sort === 'status' ? config.status : 'r.created_at'
  const direction = order === 'asc' ? 'ASC' : 'DESC'
  const result = await one(client, `SELECT
    (SELECT count(*)::integer ${filter}) AS total,
    (SELECT jsonb_build_object(${config.counts}) ${scoped}) AS counts,
    COALESCE((SELECT jsonb_agg(to_jsonb(item) - 'sort_value' ORDER BY item.sort_value ${direction}, item.id) FROM (
      SELECT r.id, r.version, ${sortField} AS sort_value, ${config.fields}${policy.fields}${directoryFields}
      ${filter} ORDER BY sort_value ${direction}, r.id LIMIT $4 OFFSET $5
    ) item), '[]') AS data`, [
    identity.id, status, search, limit, (page - 1) * limit, ...(resource === 'appointments' ? [timeZone] : []),
  ])
  return { data: result.data, meta: { page, limit, total: result.total, counts: result.counts } }
}

export function lock(client, resource, id) {
  const table = { patients: 'patients', doctors: 'doctors', doctor_slots: 'doctor_slots', appointments: 'appointments' }[resource]
  return one(client, `SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id])
}

export const insertPatient = (client, input) => one(client, `INSERT INTO patients(full_name, birth_date, gender, phone)
  VALUES ($1, $2, $3, $4) RETURNING id`, [input.fullName, input.birthDate, input.gender, input.phone])

export function changePatient(client, id, input) {
  return client.query(`UPDATE patients SET full_name = COALESCE($2, full_name),
    birth_date = CASE WHEN $3 THEN $4 ELSE birth_date END, gender = CASE WHEN $5 THEN $6 ELSE gender END,
    version = version + 1, updated_at = now() WHERE id = $1`,
  [id, input.fullName, 'birthDate' in input, input.birthDate, 'gender' in input, input.gender])
}

export const insertProvisionalPatient = client => one(client, `
  INSERT INTO patients(patient_no,full_name,provisional)
  VALUES ('TMP-' || upper(replace(gen_random_uuid()::text,'-','')),'Unidentified patient',true)
  RETURNING id
`, [])

export const archivePatient = (client, id) => client.query(`UPDATE patients SET archived_at = now(),
  updated_at = now(), version = version + 1 WHERE id = $1`, [id])

export const patientHasBookings = (client, id) => one(client, `SELECT 1 FROM appointments
  WHERE patient_id = $1 AND status IN ('booked', 'checked_in') LIMIT 1`, [id])

export const insertDoctor = (client, input) => one(client, `INSERT INTO doctors(user_id, registration_no, specialty)
  VALUES ($1, $2, $3) RETURNING id`, [input.userId, input.registrationNo, input.specialty])

export function changeDoctor(client, id, { specialty, availability }) {
  return client.query(`UPDATE doctors SET specialty = COALESCE($2, specialty),
    availability = COALESCE($3, availability), version = version + 1, updated_at = now() WHERE id = $1`,
  [id, specialty, availability])
}

export const hasFutureBookings = async (client, doctorId) => Boolean(await one(client, `
  SELECT 1 FROM appointments a JOIN doctor_slots s ON s.id = a.slot_id
  WHERE s.doctor_id = $1 AND s.ends_at > clock_timestamp() AND a.status IN ('booked', 'checked_in') LIMIT 1`, [doctorId]))

const activeDoctor = `u.active AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles role ON role.id = ur.role_id
  WHERE ur.user_id = u.id AND role.name = 'Doctor')`

export const doctorAccount = (client, id) => one(client,
  `SELECT u.id FROM users u WHERE u.id = $1 AND ${activeDoctor} FOR SHARE`, [id])

export const slot = (client, id) => one(client, 'SELECT doctor_id FROM doctor_slots WHERE id = $1', [id])

export const publishSlot = (client, id, input) => one(client, `INSERT INTO doctor_slots(doctor_id, starts_at, ends_at)
  VALUES ($1, $2, $3) RETURNING id, starts_at AS "startsAt", ends_at AS "endsAt", status, version`, [id, input.startsAt, input.endsAt])

export async function availableSlots(client, id) {
  return (await client.query(`SELECT s.id, s.starts_at AS "startsAt", s.ends_at AS "endsAt", s.status, s.version
    FROM doctor_slots s JOIN doctors d ON d.id = s.doctor_id JOIN users u ON u.id = d.user_id
    WHERE s.doctor_id = $1 AND d.availability = 'available' AND ${activeDoctor}
      AND s.status = 'published' AND s.starts_at > clock_timestamp()
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.slot_id = s.id AND a.status IN ('booked', 'checked_in', 'completed'))
    ORDER BY s.starts_at LIMIT 100`, [id])).rows
}

export const insertBooking = (client, patientId, slotId) => one(client,
  'INSERT INTO appointments(patient_id, slot_id) VALUES ($1, $2) RETURNING id', [patientId, slotId])

export const occupied = (client, id) => one(client,
  "SELECT 1 FROM appointments WHERE slot_id = $1 AND status IN ('booked', 'checked_in', 'completed') LIMIT 1", [id])

export function changeBooking(client, id, status, reason) {
  return client.query(`UPDATE appointments SET status = $2, reason = $3, version = version + 1, updated_at = now()
    WHERE id = $1`, [id, status, reason])
}

