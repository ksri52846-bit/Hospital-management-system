import { isAdmin } from '../authentication/admin.js'

export const rows = async (client, sql, values) => (await client.query(sql, values)).rows
export const first = async (client, sql, values) => (await rows(client, sql, values))[0]

const surgery = `
  SELECT s.id,s.patient_id AS "patientId",s.theatre_id AS "theatreId",s.doctor_id AS "doctorId",
    t.name AS theatre,s.procedure_name AS "procedureName",s.starts_at AS "startsAt",s.ends_at AS "endsAt",
    s.status,s.version
  FROM surgeries s JOIN theatres t ON t.id=s.theatre_id JOIN doctors d ON d.id=s.doctor_id
  WHERE ($2 OR ($3 AND d.user_id=$1) OR ($4 AND EXISTS (
    SELECT 1 FROM surgery_staff a WHERE a.surgery_id=s.id AND a.user_id=$1)))
`

function scopeValues(actor) {
  return [actor.id, actor.roles.includes('Hospital Administrator') || isAdmin(actor), actor.roles.includes('Doctor'),
    actor.roles.some(role => role === 'Doctor' || role === 'Nurse')]
}

export async function list(client, actor, filters, timeZone) {
  const result = await first(client, `
    WITH scoped AS (${surgery}), filtered AS (
      SELECT * FROM scoped WHERE ($5='all' OR status=$5)
        AND strpos(lower("procedureName"),$6)>0
    ), page AS (
      SELECT * FROM filtered ORDER BY "startsAt" DESC,id LIMIT $8 OFFSET $9
    )
    SELECT COALESCE((SELECT jsonb_agg(page ORDER BY "startsAt" DESC,id) FROM page),'[]'::jsonb) AS data,
      (SELECT count(*)::int FROM filtered) AS total,
      (SELECT jsonb_build_object('total',count(*),
        'today', count(*) FILTER (WHERE "startsAt">=date_trunc('day',now(),$7)
          AND "startsAt"<((date_trunc('day',now(),$7) AT TIME ZONE $7) + interval '1 day') AT TIME ZONE $7),
        'upcoming', count(*) FILTER (WHERE "startsAt">now() AND status IN ('scheduled','confirmed')))
      FROM scoped) AS summary
    `, [...scopeValues(actor), filters.status, filters.search, timeZone, filters.limit, (filters.page - 1) * filters.limit])
  return { data: result.data, meta: { page: filters.page, limit: filters.limit, total: result.total, summary: result.summary } }
}

export function detail(client, actor, id) {
  return first(client, `SELECT * FROM (${surgery}) AS scoped WHERE id=$5`, [...scopeValues(actor), id])
}
