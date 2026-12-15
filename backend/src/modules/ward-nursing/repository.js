import { isAdmin } from '../authentication/admin.js'

export const first = async (client, sql, values) => (await client.query(sql, values)).rows[0]

const wardFields = 'w.id, w.name, w.type, w.active, w.version'
const nurseFields = 'n.id, n.user_id AS "userId", n.registration_no AS "registrationNo", n.duty_status AS "dutyStatus", n.version'

export function scope(resource, actor) {
  const admin = actor.roles.includes('Hospital Administrator') || isAdmin(actor)
  const nurse = actor.roles.includes('Nurse')
  if (resource === 'nurses') return admin ? 'true' : nurse ? 'n.user_id = $1' : 'false'
  if (admin) return 'true'
  if (nurse) return `w.active AND EXISTS (
    SELECT 1 FROM nurse_shifts s JOIN nurses n ON n.id = s.nurse_id
    WHERE n.user_id = $1 AND s.ward_id = w.id AND s.ends_at > transaction_timestamp()
  )`
  return actor.roles.includes('Receptionist') ? 'w.active' : 'false'
}

export function source(resource, actor) {
  if (resource === 'nurses') {
    return `SELECT ${nurseFields}, n.duty_status AS status, lower(n.registration_no) AS search
      FROM nurses n WHERE ($1::uuid IS NOT NULL) AND (${scope(resource, actor)})`
  }
  const admin = actor.roles.includes('Hospital Administrator') || isAdmin(actor)
  return `SELECT ${admin ? wardFields : 'w.id, w.name, w.type'},
    CASE WHEN w.active THEN 'active' ELSE 'inactive' END AS status,
    lower(w.name || ' ' || w.type) AS search,
    (SELECT count(*)::int FROM beds b WHERE b.ward_id = w.id AND (${admin ? 'true' : 'b.active'})) AS beds,
    (SELECT count(*)::int FROM beds b WHERE b.ward_id = w.id AND w.active AND b.active
     AND NOT EXISTS (SELECT 1 FROM admissions a WHERE a.bed_id = b.id AND a.discharged_at IS NULL)) AS available
    FROM wards w WHERE ($1::uuid IS NOT NULL) AND (${scope(resource, actor)})`
}

export async function list(client, resource, actor, { page, limit, search, status }) {
  const result = await first(client, `WITH source AS (${source(resource, actor)}),
    filtered AS (SELECT * FROM source WHERE strpos(search, $2) > 0 AND ($3 = 'all' OR status = $3))
    SELECT (SELECT count(*)::int FROM filtered) AS total,
    (SELECT jsonb_build_object('total', count(*)${resource === 'wards'
      ? ", 'beds', COALESCE(sum(beds),0), 'available', COALESCE(sum(available),0)"
      : ", 'onShift', count(*) FILTER (WHERE status = 'on_shift'), 'offDuty', count(*) FILTER (WHERE status = 'off_duty')"}) FROM source) AS counts,
    COALESCE((SELECT jsonb_agg(to_jsonb(entry) - 'search' ORDER BY search,id) FROM
      (SELECT * FROM filtered ORDER BY search,id LIMIT $4 OFFSET $5) entry), '[]'::jsonb) AS data`,
  [actor.id, search, status, limit, (page - 1) * limit])
  return { data: result.data, meta: { page, limit, total: result.total, counts: result.counts } }
}

export async function detail(client, resource, actor, id) {
  const row = await first(client, `SELECT to_jsonb(entry) - 'search' AS data
    FROM (${source(resource, actor)}) entry WHERE id = $2`, [actor.id, id])
  if (!row) return null
  if (resource === 'nurses') {
    row.data.shifts = (await client.query(`SELECT s.id, s.ward_id AS "wardId", w.name AS "wardName",
      s.starts_at AS "startsAt", s.ends_at AS "endsAt" FROM nurse_shifts s JOIN wards w ON w.id=s.ward_id
      WHERE s.nurse_id=$1 ORDER BY s.starts_at DESC, s.id LIMIT 100`, [id])).rows
  } else {
    const admin = actor.roles.includes('Hospital Administrator')
    row.data.bedList = (await client.query(`SELECT b.id,b.bed_no AS "bedNo",
      w.active AND b.active AND a.id IS NULL AS available
      ${admin ? ',b.active,a.id AS "admissionId",a.version AS "admissionVersion",a.patient_id AS "patientId"' : ''}
      FROM beds b JOIN wards w ON w.id=b.ward_id
      LEFT JOIN admissions a ON a.bed_id=b.id AND a.discharged_at IS NULL
      WHERE b.ward_id=$1 ${admin ? '' : 'AND b.active'} ORDER BY b.bed_no,b.id`, [id])).rows
    if (admin) {
      row.data.recentAdmissions = (await client.query(`SELECT a.id,b.bed_no AS "bedNo",a.patient_id AS "patientId",
        a.admitted_at AS "admittedAt",a.discharged_at AS "closedAt"
        FROM admissions a JOIN beds b ON b.id=a.bed_id WHERE b.ward_id=$1
        ORDER BY a.admitted_at DESC,a.id LIMIT 20`, [id])).rows
    }
  }
  return row.data
}
