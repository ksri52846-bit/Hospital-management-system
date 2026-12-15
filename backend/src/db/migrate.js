import { readdir, readFile } from 'node:fs/promises'
import { createPool, databaseErrorMessage, transaction } from '../config/database.js'
import { readMigrationDatabaseUrl } from '../config/environment.js'

const pool = createPool(readMigrationDatabaseUrl(process.env))
const directory = new URL('./migrations/', import.meta.url)
try {
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(640010)')
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)')
    for (const name of (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name])
      if (applied.rowCount) continue
      await client.query(await readFile(new URL(name, directory), 'utf8'))
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name])
      console.log('Applied', name)
    }
  })
} catch (error) {
  console.error(databaseErrorMessage(error, 'MIGRATION_DATABASE_URL'))
  process.exitCode = 1
} finally {
  await pool.end()
}
