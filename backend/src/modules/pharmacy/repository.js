const prescriptionFields = `p.id, p.record_id AS "recordId", p.doctor_id AS "doctorId",
  p.status, p.version, p.created_at AS "createdAt", p.signed_at AS "signedAt",
  p.dispensed_at AS "dispensedAt"`
const prescriptionScope = `FROM prescriptions p JOIN doctors d ON d.id = p.doctor_id
  WHERE (d.user_id = $1 AND $2) OR ($3 AND p.status IN ('signed','dispensed'))`
const medicineFields = `m.id, m.sku, m.name, m.category, m.reorder_level AS "reorderLevel",
  m.unit_price::text AS "unitPrice", m.version, m.created_at AS "createdAt", stock.quantity::text AS "availableQuantity",
  CASE WHEN stock.quantity = 0 THEN 'out_of_stock'
       WHEN stock.quantity <= m.reorder_level THEN 'low_stock' ELSE 'in_stock' END AS status`
const hospitalDate = '(statement_timestamp() AT TIME ZONE $1)::date'
const expiryWarningDays = 30
const medicineStock = `FROM medicines m CROSS JOIN LATERAL (
  SELECT COALESCE(sum(quantity), 0) AS quantity,
    count(*) FILTER (WHERE quantity > 0 AND expiry_date <= ${hospitalDate} + ${expiryWarningDays}) AS expiring
  FROM medicine_batches
  WHERE medicine_id = m.id AND expiry_date > ${hospitalDate}
) stock`

async function one(client, sql, values) {
  return (await client.query(sql, values)).rows[0]
}

function prescriptionProjection(actor) {
  return actor.roles.includes('Pharmacist')
    ? `p.id, p.status, p.version, p.created_at AS "createdAt", p.signed_at AS "signedAt", p.dispensed_at AS "dispensedAt"`
    : prescriptionFields
}

export async function list(client, resource, actor, timeZone, { page, limit, status, search }) {
  const prescriptions = resource === 'prescriptions'
  const showExpiry = !prescriptions && actor.roles.includes('Pharmacist')
  const source = prescriptions
    ? `SELECT ${prescriptionProjection(actor)}, p.id::text AS search ${prescriptionScope}`
    : `SELECT ${medicineFields}, lower(m.sku || ' ' || m.name || ' ' || m.category) AS search
        ${showExpiry ? ', stock.expiring' : ''} ${medicineStock}`
  const parameters = prescriptions
    ? [actor.id, actor.roles.includes('Doctor'), actor.roles.includes('Pharmacist')]
    : [timeZone]
  const index = parameters.length
  const result = await one(client, `WITH source AS (${source}),
    filtered AS (SELECT * FROM source WHERE ($${index + 1} = 'all' OR status = $${index + 1})
      AND strpos(search, $${index + 2}) > 0)
    SELECT (SELECT count(*)::integer FROM filtered) AS total,
      (SELECT jsonb_build_object('total', count(*), 'today',
        count(*) FILTER (WHERE ("createdAt" AT TIME ZONE $${index + 5})::date =
          (statement_timestamp() AT TIME ZONE $${index + 5})::date),
        'pending', count(*) FILTER (WHERE status IN ('draft','signed')),
        'dispensed', count(*) FILTER (WHERE status = 'dispensed'),
        'lowStock', count(*) FILTER (WHERE status = 'low_stock'),
        'outOfStock', count(*) FILTER (WHERE status = 'out_of_stock')
        ${showExpiry ? ", 'expiringBatches', COALESCE(sum(expiring), 0)" : ''}) FROM source) AS counts,
      COALESCE((SELECT jsonb_agg(to_jsonb(entry) - 'search' - 'expiring' ORDER BY "createdAt" DESC, id)
        FROM (SELECT * FROM filtered ORDER BY "createdAt" DESC, id LIMIT $${index + 3} OFFSET $${index + 4}) entry),
        '[]'::jsonb) AS data`, [...parameters, status, search, limit, (page - 1) * limit, timeZone])
  return { data: result.data, meta: { page, limit, total: result.total, counts: result.counts } }
}

export function readPrescription(client, actor, id) {
  return one(client, `SELECT * FROM (SELECT ${prescriptionProjection(actor)} ${prescriptionScope}) scoped WHERE id = $4`,
    [actor.id, actor.roles.includes('Doctor'), actor.roles.includes('Pharmacist'), id])
}

export function readMedicine(client, timeZone, id) {
  return one(client, `SELECT ${medicineFields} ${medicineStock} WHERE m.id = $2`, [timeZone, id])
}

export async function items(client, id) {
  return (await client.query(`SELECT i.id, i.medicine_id AS "medicineId", i.medicine_name AS "medicineName",
    i.dose, i.frequency, i.duration, i.quantity FROM prescription_items i
    WHERE prescription_id = $1 ORDER BY i.id`, [id])).rows
}

export const lockPrescription = (client, id) => one(client, 'SELECT * FROM prescriptions WHERE id = $1 FOR UPDATE', [id])
export const lockMedicine = (client, id) => one(client, 'SELECT id, version FROM medicines WHERE id = $1 FOR UPDATE', [id])
export const touchMedicine = (client, id) => client.query('UPDATE medicines SET version = version + 1 WHERE id = $1', [id])
export const insertPrescription = (client, { recordId, doctorId }) =>
  one(client, 'INSERT INTO prescriptions(record_id, doctor_id) VALUES ($1,$2) RETURNING id', [recordId, doctorId])

export async function addItem(client, id, { medicineId, dose, frequency, duration, quantity }) {
  return one(client, `INSERT INTO prescription_items(prescription_id, medicine_id, medicine_name, dose, frequency, duration, quantity)
    SELECT $1, id, name, $3, $4, $5, $6 FROM medicines WHERE id = $2 RETURNING id`, [id, medicineId, dose, frequency, duration, quantity])
}

export const clearItems = (client, id) => client.query('DELETE FROM prescription_items WHERE prescription_id = $1', [id])
export const touchPrescription = (client, id) => client.query('UPDATE prescriptions SET version = version + 1 WHERE id = $1', [id])
export const sign = (client, id) => client.query(
  "UPDATE prescriptions SET status = 'signed', signed_at = now(), version = version + 1 WHERE id = $1", [id])
export const cancel = (client, id, reason) => client.query(
  "UPDATE prescriptions SET status = 'cancelled', cancellation_reason = $2, version = version + 1 WHERE id = $1", [id, reason])
export const markDispensed = (client, id, actor, key) => client.query(
  `UPDATE prescriptions SET status = 'dispensed', dispensed_at = now(), dispensed_by = $2, dispense_key = $3,
    version = version + 1 WHERE id = $1`, [id, actor, key])

export const addMedicine = (client, input) => one(client, `INSERT INTO medicines(sku,name,category,reorder_level,unit_price)
  VALUES ($1,$2,$3,$4,$5) RETURNING id`, [input.sku, input.name, input.category, input.reorderLevel, input.unitPrice])
export const updateMedicine = (client, id, input) => client.query(`UPDATE medicines SET
  sku = COALESCE($2,sku), name = COALESCE($3,name), category = COALESCE($4,category),
  reorder_level = COALESCE($5,reorder_level), unit_price = COALESCE($6,unit_price), version = version + 1 WHERE id = $1`,
  [id, input.sku, input.name, input.category, input.reorderLevel, input.unitPrice])

export const receive = (client, id, { batchNo, expiryDate, quantity }) => one(client, `INSERT INTO medicine_batches
  (medicine_id,batch_no,expiry_date,quantity)
  SELECT $1,$2,$3,$4 RETURNING id`, [id, batchNo, expiryDate, quantity])
export const localDate = async (client, timeZone) =>
  (await one(client, 'SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS day', [timeZone])).day

export async function batches(client, medicineId, day) {
  return (await client.query(`SELECT id, quantity FROM medicine_batches
    WHERE medicine_id = $1 AND expiry_date > $2 AND quantity > 0 ORDER BY expiry_date, id FOR UPDATE`,
  [medicineId, day])).rows
}

export const decrement = (client, id, quantity) =>
  client.query('UPDATE medicine_batches SET quantity = quantity - $2 WHERE id = $1', [id, quantity])

export const movement = (client, batchId, itemId, delta, reason, actorId) => client.query(
  'INSERT INTO stock_movements(batch_id,prescription_item_id,delta,reason,actor_user_id) VALUES ($1,$2,$3,$4,$5)',
  [batchId, itemId, delta, reason, actorId])

export async function inventory(client, id, timeZone) {
  return (await client.query(`SELECT id, batch_no AS "batchNo", expiry_date::text AS "expiryDate", quantity
    , CASE WHEN expiry_date <= ${hospitalDate} THEN 'expired'
        WHEN quantity > 0 AND expiry_date <= ${hospitalDate} + ${expiryWarningDays} THEN 'expiring'
        WHEN quantity = 0 THEN 'depleted' ELSE 'available' END AS status
    FROM medicine_batches WHERE medicine_id = $2 ORDER BY expiry_date, id LIMIT 100`, [timeZone, id])).rows
}

export async function stockHistory(client, id) {
  return (await client.query(`SELECT s.id, b.batch_no AS "batchNo", s.delta, s.reason,
    s.created_at AS "createdAt" FROM stock_movements s JOIN medicine_batches b ON b.id = s.batch_id
    WHERE b.medicine_id = $1 ORDER BY s.created_at DESC, s.id LIMIT 100`, [id])).rows
}
