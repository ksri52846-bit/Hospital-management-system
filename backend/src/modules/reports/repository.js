import { transaction } from '../../config/database.js'
import { maxRows } from './export.js'

const units = { daily: 'day', weekly: 'week', monthly: 'month' }

// Aggregate sources independently so neither visits nor payments multiply registrations.
const query = `
WITH bounds AS (
  SELECT $1::date AS first, $2::date AS last,
    $1::date::timestamp AT TIME ZONE $3 AS lo,
    ($2::date + 1)::timestamp AT TIME ZONE $3 AS hi
), calendar AS (
  SELECT first+n AS day, date_trunc($4, (first+n)::timestamp)::date AS bucket
  FROM bounds CROSS JOIN LATERAL generate_series(0,last-first) AS days(n)
), registrations AS (
  SELECT (created_at AT TIME ZONE $3)::date AS day, count(*) AS patients
  FROM report_registrations, bounds
  WHERE $5 AND created_at >= lo AND created_at < hi GROUP BY 1
), visits AS (
  SELECT (starts_at AT TIME ZONE $3)::date AS day,
    CASE WHEN $10 THEN specialty END AS specialty, count(*) AS appointments
  FROM report_appointments, bounds
  WHERE $6 AND ($7::uuid IS NULL OR user_id=$7) AND starts_at >= lo AND starts_at < hi
  GROUP BY 1,2
), daily_visits AS (
  SELECT day, sum(appointments) AS appointments FROM visits GROUP BY day
), collections AS (
  SELECT (created_at AT TIME ZONE $3)::date AS day, sum(amount) AS revenue
  FROM report_collections, bounds
  WHERE $8 AND ($9::uuid IS NULL OR actor_id=$9) AND created_at >= lo AND created_at < hi
  GROUP BY 1
), series AS (
  SELECT min(day) AS first, max(day) AS last, coalesce(sum(patients),0) AS patients,
    coalesce(sum(appointments),0) AS appointments, coalesce(sum(revenue),0.00) AS revenue
  FROM calendar LEFT JOIN registrations USING(day)
  LEFT JOIN daily_visits USING(day) LEFT JOIN collections USING(day)
  GROUP BY bucket
), departments AS (
  SELECT specialty, sum(appointments) AS appointments
  FROM visits WHERE $10 GROUP BY specialty ORDER BY appointments DESC,specialty LIMIT $11
)
SELECT
  (SELECT jsonb_strip_nulls(jsonb_build_object(
    'patients', CASE WHEN $5 THEN sum(patients) END,
    'appointments', CASE WHEN $6 THEN sum(appointments) END,
    'revenue', CASE WHEN $8 THEN sum(revenue)::text END)) FROM series) AS totals,
  (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'from',first,'to',last,'patients',CASE WHEN $5 THEN patients END,
    'appointments',CASE WHEN $6 THEN appointments END,
    'revenue',CASE WHEN $8 THEN revenue::text END)) ORDER BY first) FROM series) AS series,
  (SELECT coalesce(jsonb_agg(d ORDER BY appointments DESC,specialty),'[]'::jsonb) FROM departments d) AS departments`

export function readReport(pool, scope, { from, to, groupBy = 'daily' }, timeZone) {
  return transaction(pool, async client => {
    await client.query('SET TRANSACTION READ ONLY')
    const { rows: [result] } = await client.query(query, [
      from, to, timeZone, units[groupBy], scope.patients, scope.appointments, scope.doctor,
      scope.revenue, scope.cashier, scope.departments, maxRows + 1,
    ])
    if (!scope.departments) delete result.departments
    return result
  })
}

// Only overlap identical reads. No completed result or request credentials are retained.
export function createReader(pool) {
  const pending = new Map()
  return (scope, { from, to, groupBy = 'daily' }, zone) => {
    const key = JSON.stringify([scope, from, to, groupBy, zone])
    if (!pending.has(key)) {
      const read = readReport(pool, scope, { from, to, groupBy }, zone)
      pending.set(key, read.finally(() => pending.delete(key)))
    }
    return pending.get(key)
  }
}
