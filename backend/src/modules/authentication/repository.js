export function insertReset(client, userId, digest) {
  return client.query("INSERT INTO reset_tokens(user_id,token_hash,expires_at) VALUES ($1,$2,clock_timestamp()+interval '15 minutes')",
    [userId, digest])
}
export function cancelReset(client, digest) {
  return client.query('UPDATE reset_tokens SET used_at=now(),updated_at=now(),version=version+1 WHERE token_hash=$1 AND used_at IS NULL', [digest])
}
export function insertSession(client, { id, userId, hash, expiresAt }) {
  return client.query('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)', [id,userId,hash,expiresAt])
}
export async function session(client, id, lock = false) {
  return (await client.query('SELECT id,user_id,token_hash,revoked_at,expires_at FROM sessions WHERE id=$1' +
    (lock ? ' FOR UPDATE' : ''), [id])).rows[0]
}
export function rotate(client, id, hash) {
  return client.query('UPDATE sessions SET token_hash=$2,updated_at=now(),version=version+1 WHERE id=$1', [id,hash])
}
export function revoke(client, id) {
  return client.query('UPDATE sessions SET revoked_at=now(),updated_at=now(),version=version+1 WHERE id=$1 AND revoked_at IS NULL', [id])
}
export function revokeAll(client, userId) {
  return client.query('UPDATE sessions SET revoked_at=now(),updated_at=now(),version=version+1 WHERE user_id=$1 AND revoked_at IS NULL', [userId])
}
export async function resetByHash(client, hash) {
  return (await client.query('SELECT id,user_id FROM reset_tokens WHERE token_hash=$1', [hash])).rows[0]
}
export function consumeReset(client, id) {
  return client.query('UPDATE reset_tokens SET used_at=now(),updated_at=now(),version=version+1 WHERE id=$1 AND used_at IS NULL AND expires_at>clock_timestamp()', [id])
}
export function invalidateResets(client, userId) {
  return client.query('UPDATE reset_tokens SET used_at=now(),updated_at=now(),version=version+1 WHERE user_id=$1 AND used_at IS NULL', [userId])
}
