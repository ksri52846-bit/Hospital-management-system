const one = async (client, sql, params) => (await client.query(sql, params)).rows[0]

// Keep aggregate values as decimal strings even inside JSON projections.
const projection = `
  SELECT b.id,b.bill_no AS "billNo",b.version,b.status,b.issued_at AS "issuedAt",
    b.created_at AS "createdAt",p.patient_no AS "patientNo",
    i.total,m.paid,i.total-m.paid AS balance
  FROM bills b JOIN patients p ON p.id=b.patient_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(quantity*unit_price),0.00) total
    FROM bill_items WHERE bill_id=b.id) i
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0.00) paid FROM payments WHERE bill_id=b.id) m
  WHERE ($1::uuid IS NULL OR (p.user_id=$1 AND b.issued_at IS NOT NULL))`

const sorts = { createdAt: '"createdAt"', billNo: '"billNo"', total: 'total', balance: 'balance' }

export async function list(client, owner, { page, limit, search, status, sort, order }) {
  const column = Object.hasOwn(sorts, sort) ? sorts[sort] : sorts.createdAt
  const direction = order === 'asc' ? 'ASC' : 'DESC'
  const { data, count, total, paid, pending } = await one(client, `
    WITH scoped AS (${projection} AND ($2='all' OR b.status=$2)
      AND strpos(lower(b.bill_no || ' ' || p.patient_no),lower($3))>0),
    visible AS (SELECT * FROM scoped ORDER BY ${column} ${direction},id LIMIT $4 OFFSET $5)
    SELECT count(*)::int AS count,
      coalesce(sum(total) FILTER (WHERE status<>'draft'),0.00) AS total,
      coalesce(sum(paid),0.00) AS paid,
      coalesce(sum(balance) FILTER (WHERE status<>'draft'),0.00) AS pending,
      (SELECT coalesce(json_agg(row_to_json(v)),'[]') FROM
        (SELECT id,"billNo","patientNo",status,"issuedAt",version,total::text,paid::text,balance::text FROM visible) v) AS data
    FROM scoped`, [owner, status, search, limit, (page - 1) * limit])
  return { data, meta: { page, limit, total: count, amounts: { total, paid, pending } } }
}

export const summary = (client, owner, id) => one(client, projection + ' AND b.id=$2', [owner, id])
export const lock = (client, id) => one(client, 'SELECT id FROM bills WHERE id=$1 FOR UPDATE', [id])
export const create = (client, patientId) => one(client,
  'INSERT INTO bills(patient_id) VALUES ($1) RETURNING id', [patientId])

const receipt = 'id,bill_id AS "billId",amount,method,kind,created_at AS "createdAt"'

export async function detail(client, owner, id) {
  const bill = await summary(client, owner, id)
  if (!bill) return
  bill.items = (await client.query(`SELECT id,description,quantity,unit_price AS "unitPrice",
    quantity*unit_price AS amount FROM bill_items WHERE bill_id=$1 ORDER BY id`, [id])).rows
  bill.receipts = (await client.query(`SELECT ${receipt} FROM payments WHERE bill_id=$1 ORDER BY created_at,id`, [id])).rows
  return bill
}

export function saveItem(client, id, { itemId, description, quantity, unitPrice }) {
  const values = [id, description, quantity, unitPrice]
  return itemId
    ? one(client, 'UPDATE bill_items SET description=$2,quantity=$3,unit_price=$4 WHERE bill_id=$1 AND id=$5 RETURNING id', [...values, itemId])
    : one(client, 'INSERT INTO bill_items(bill_id,description,quantity,unit_price) VALUES ($1,$2,$3,$4) RETURNING id', values)
}

export const advance = (client, id, status) => client.query(`UPDATE bills SET version=version+1,
  status=$2,issued_at=CASE WHEN status='draft' AND $2='issued' THEN clock_timestamp() ELSE issued_at END
  WHERE id=$1`, [id, status])

export const replay = (client, id, actor, input) => one(client, `SELECT ${receipt},
  bill_id=$2 AND actor_id=$3 AND amount=$4 AND method=$5 AND kind='payment' AS equivalent
  FROM payments WHERE idempotency_key=$1`, [input.idempotencyKey, id, actor, input.amount, input.method])

export const payment = (client, id, actor, input) => one(client, `
  INSERT INTO payments(bill_id,actor_id,amount,method,idempotency_key)
  VALUES ($1,$2,$3,$4,$5) RETURNING ${receipt}`, [id, actor, input.amount, input.method, input.idempotencyKey])
