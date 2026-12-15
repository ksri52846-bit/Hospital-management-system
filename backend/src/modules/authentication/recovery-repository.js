export async function useRecoverySchema(client) {
  await client.query('SET LOCAL search_path = pg_catalog, public, pg_temp')
}

export async function isLocalOwner(client) {
  const result = await client.query(`
    SELECT 1 FROM pg_catalog.pg_database
    WHERE datname = current_database() AND datname = 'careplus_dev'
      AND pg_catalog.pg_get_userbyid(datdba) = session_user AND current_user = session_user
      AND inet_server_addr() = '127.0.0.1'::inet AND inet_client_addr() = '127.0.0.1'::inet`)
  return result.rowCount === 1
}

export async function recoveryTarget(client, email, lock = false) {
  const result = await client.query(`
    SELECT u.id, u.version FROM public.users u
    JOIN public.user_roles ur ON ur.user_id = u.id
    JOIN public.roles r ON r.id = ur.role_id
    WHERE u.email = $1 AND u.active AND NOT u.pending_staff_activation
      AND r.name = 'Super Admin'
    ` + (lock ? 'FOR UPDATE OF u, ur, r' : ''), [email])
  return result.rowCount === 1 ? result.rows[0] : null
}
