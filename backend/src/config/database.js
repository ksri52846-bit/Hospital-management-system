import pg from 'pg'

export function createPool(connectionString) {
  if (!connectionString) throw new Error('A PostgreSQL connection URL is required.')
  return new pg.Pool({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 10000 })
}

export function databaseErrorMessage(error, setting) {
  switch (error.code) {
    case 'ECONNREFUSED':
      return `PostgreSQL refused the connection. Check the server status, host, and port in ${setting}.`
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return `Could not resolve the PostgreSQL host in ${setting}.`
    case '28P01':
    case '28000':
      return `PostgreSQL rejected the login. Check the role, password, and server authentication settings for ${setting}.`
    case '3D000':
      return `PostgreSQL could not find the database in ${setting}.`
    case '42501':
      return `PostgreSQL denied access. Check the database privileges for the role in ${setting}.`
    default:
      return `PostgreSQL operation failed. Check connectivity and database configuration for ${setting}.`
  }
}

export async function transaction(pool, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
