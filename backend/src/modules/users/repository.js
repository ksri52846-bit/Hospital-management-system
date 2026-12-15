const projection = `u.id, u.email, u.full_name AS "fullName", u.pending_staff_activation AS "pendingRegistration",
  u.active, u.version, u.created_at AS "createdAt",
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'permissions', r.permissions) ORDER BY r.name)
  FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id), '[]') AS roles`

async function first(client, sql, values) {
  return (await client.query(sql, values)).rows[0]
}
export const findUser = (client, id) => first(client, `SELECT ${projection} FROM users u WHERE u.id = $1`, [id])
export const lockUser = (client, id) => first(client, 'SELECT id,email,active,version,password_hash FROM users WHERE id=$1 FOR UPDATE', [id])
export const advanceRoleVersion = (client, id, version) => client.query(
  'UPDATE users SET version=version+1,updated_at=now() WHERE id=$1 AND version=$2', [id, version])
export const findPassword = (client, email) => first(client, 'SELECT id,password_hash FROM users WHERE email=$1', [email])
export async function getIdentity(client, id) {
  const user = await findUser(client, id)
  if (!user?.active) return null
  return { id, email: user.email, roles: user.roles.map(role => role.name), permissions: [...new Set(user.roles.flatMap(role => role.permissions))] }
}
export function listUsers(client, { page, limit, search, status, sort, order }) {
  const filter = `WHERE ($1::text = '' OR position($1 IN u.email) > 0) AND ($2::boolean IS NULL OR u.active = $2)`
  const column = { email: 'u.email', createdAt: 'u.created_at' }[sort]
  const direction = order === 'asc' ? 'ASC' : 'DESC'
  return first(client, `SELECT (SELECT count(*)::integer FROM users u ${filter}) AS total,
    COALESCE((SELECT jsonb_agg(result) FROM
    (SELECT ${projection} FROM users u ${filter} ORDER BY ${column} ${direction}, u.id LIMIT $3 OFFSET $4) result), '[]') AS data`,
    [search, status === 'all' ? null : status === 'active', limit, (page - 1) * limit])
}
export async function listRoles(client) {
  return (await client.query('SELECT id,name,permissions FROM roles ORDER BY name')).rows
}
export const insertUser = (client, email, hash, active, { fullName = null, pendingRegistration = false } = {}) => first(client,
  'INSERT INTO users(email,password_hash,active,full_name,pending_staff_activation) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING RETURNING id',
  [email, hash, active, fullName, pendingRegistration])
export function updateUser(client, id, { email, active, passwordHash, finishRegistration = false }) {
  return client.query(`UPDATE users SET email=COALESCE($2,email), active=COALESCE($3,active),
    password_hash=COALESCE($4,password_hash), pending_staff_activation=pending_staff_activation AND NOT $5,
    updated_at=now(), version=version+1 WHERE id=$1`,
    [id, email ?? null, active ?? null, passwordHash ?? null, finishRegistration])
}
export async function changeRoles(client, id, roleIds) {
  await client.query('DELETE FROM user_roles WHERE user_id=$1', [id])
  await client.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,unnest($2::uuid[])', [id, roleIds])
}
export const lockAdminChanges = client => client.query('SELECT pg_advisory_xact_lock(640011)')
export const activeAdmins = client => first(client, `SELECT count(*)::integer AS total FROM users u
  JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
  WHERE u.active AND u.password_hash IS NOT NULL AND r.name='Super Admin'`)

