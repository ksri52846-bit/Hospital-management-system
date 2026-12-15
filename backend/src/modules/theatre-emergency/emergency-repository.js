import { first } from './repository.js'
import { isAdmin } from '../authentication/admin.js'

const scope = `
  SELECT e.*,p.patient_no,p.provisional,
    ($4 AND d.user_id=$1) IS TRUE AS doctor,
    ($5 AND EXISTS(SELECT 1 FROM emergency_case_nurses n JOIN nurses u ON u.id=n.nurse_id
      WHERE n.case_id=e.id AND u.user_id=$1 AND n.removed_at IS NULL)) AS nurse
  FROM emergency_cases e JOIN patients p ON p.id=e.patient_id
  LEFT JOIN doctors d ON d.id=e.assigned_doctor_id
`

function scoped(actor) {
  return {
    sql: `WITH eligible AS (${scope}), visible AS (
      SELECT id,status,version,arrival_at AS "arrivalAt",
        CASE WHEN doctor OR nurse OR $3 THEN patient_id END AS "patientId",
        CASE WHEN (doctor OR nurse OR $3) AND NOT provisional THEN patient_no END AS "patientNumber",
        CASE WHEN (doctor OR nurse OR $3) AND provisional THEN patient_no END AS "temporaryIdentifier",
        CASE WHEN doctor OR nurse THEN acuity END AS acuity,
        CASE WHEN doctor THEN notes END AS notes,
        CASE WHEN doctor THEN disposition_reason END AS "dispositionReason",
        CASE WHEN $2 THEN assigned_doctor_id END AS "assignedDoctorId",
        CASE WHEN $2 OR doctor THEN admission_id END AS "admissionId",
        CASE WHEN $2 THEN (SELECT jsonb_agg(n.nurse_id ORDER BY n.nurse_id)
          FROM emergency_case_nurses n WHERE n.case_id=eligible.id AND n.removed_at IS NULL) END AS "nurseIds"
      FROM eligible WHERE $2 OR $3 OR doctor OR nurse
    )`,
    values: [actor.id, actor.roles.includes('Hospital Administrator'), actor.roles.includes('Receptionist') || isAdmin(actor),
      actor.roles.includes('Doctor'), actor.roles.includes('Nurse')],
  }
}

export async function detailEmergency(client, actor, id) {
  const { sql, values } = scoped(actor)
  const row = await first(client, sql + ' SELECT jsonb_strip_nulls(to_jsonb(visible)) AS data FROM visible WHERE id=$6',
    [...values, id])
  return row?.data
}

export async function listEmergency(client, actor, filters) {
  const { sql, values } = scoped(actor)
  const { data, total, summary } = await first(client, sql + `,
    filtered AS (SELECT * FROM visible
      WHERE ($6='all' OR status=$6) AND
        (strpos(id::text,$7)>0 OR strpos(lower("temporaryIdentifier"),$7)>0)),
    page AS (SELECT * FROM filtered ORDER BY "arrivalAt" DESC,id LIMIT $8 OFFSET $9)
    SELECT (SELECT count(*)::int FROM filtered) AS total,
      (SELECT jsonb_build_object('total',count(*),
        'active',count(*) FILTER (WHERE status NOT IN ('transferred','closed')),
        'resolved',count(*) FILTER (WHERE status IN ('transferred','closed'))) FROM visible) AS summary,
      COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(page)) - 'notes' - 'dispositionReason'
        ORDER BY "arrivalAt" DESC,id) FROM page),'[]'::jsonb) AS data
  `, [...values, filters.status, filters.search, filters.limit, (filters.page - 1) * filters.limit])
  return { data, meta: { page: filters.page, limit: filters.limit, total, summary } }
}

export const lockCase = (client, id) => first(client, `SELECT e.id,e.patient_id,e.status,e.version,d.user_id AS doctor_user_id
  FROM emergency_cases e LEFT JOIN doctors d ON d.id=e.assigned_doctor_id WHERE e.id=$1 FOR UPDATE OF e`, [id])
export const activePatient = (client, id) => first(client, 'SELECT id FROM patients WHERE id=$1 AND archived_at IS NULL', [id])
export const insertCase = (client, id) => first(client, 'INSERT INTO emergency_cases(patient_id) VALUES ($1) RETURNING id', [id])
export const activeClinician = (client, id, doctor) => first(client, `SELECT u.id FROM
  ${doctor ? 'doctors' : 'nurses'} c JOIN users u ON u.id=c.user_id
  JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
  WHERE c.id=$1 AND u.active AND r.name=$2 ${doctor ? "AND c.availability='available'" : ''}`,
  [id, doctor ? 'Doctor' : 'Nurse'])
export const setDoctor = (client, id, doctorId) => client.query(
  'UPDATE emergency_cases SET assigned_doctor_id=$2,version=version+1 WHERE id=$1', [id, doctorId])
export const setNurse = async (client, id, nurseId, remove) => {
  const result = await client.query(remove
    ? `UPDATE emergency_case_nurses SET removed_at=clock_timestamp()
        WHERE case_id=$1 AND nurse_id=$2 AND removed_at IS NULL`
    : `INSERT INTO emergency_case_nurses(case_id,nurse_id) VALUES ($1,$2)
        ON CONFLICT (case_id,nurse_id) WHERE removed_at IS NULL DO NOTHING`, [id, nurseId])
  if (result.rowCount) await client.query('UPDATE emergency_cases SET version=version+1 WHERE id=$1', [id])
  return result.rowCount
}
export const setTriage = (client, id, input) => client.query(`UPDATE emergency_cases
  SET status='triaged',acuity=COALESCE($2,acuity),notes=CASE WHEN $3 THEN $4 ELSE notes END,
    version=version+1 WHERE id=$1`, [id, input.acuity, Object.hasOwn(input, 'notes'), input.notes ?? null])
export const setDisposition = (client, id, status, reason, admissionId) => client.query(`UPDATE emergency_cases
  SET status=$2,disposition_reason=COALESCE($3,disposition_reason),admission_id=$4,version=version+1 WHERE id=$1`,
  [id, status, reason ?? null, admissionId ?? null])
