import { createPool, transaction } from '../../config/database.js'
import { readEnvironment, readMigrationDatabaseUrl } from '../../config/environment.js'
import { hashPassword, password } from '../../modules/authentication/credentials.js'
import { email } from '../../utils/validation.js'
import { insertUser, changeRoles, lockAdminChanges } from '../../modules/users/repository.js'

if (process.env.SYNTHETIC_SEED !== 'yes') throw new Error('Enable SYNTHETIC_SEED only for a dedicated synthetic database.')
const parsedEmail = email.safeParse(process.env.SEED_ADMIN_EMAIL)
const parsedPassword = password.safeParse(process.env.SEED_ADMIN_PASSWORD)
if (!parsedEmail.success || !parsedPassword.success) throw new Error('Invalid synthetic admin configuration.')
const hash = await hashPassword(parsedPassword.data, readEnvironment(process.env))
const pool = createPool(readMigrationDatabaseUrl(process.env))
try {
  await transaction(pool, async client => {
    await lockAdminChanges(client)
    if ((await client.query('SELECT 1 FROM users LIMIT 1')).rowCount) throw new Error('Bootstrap requires an empty users table.')
    const { rows: [role] } = await client.query("SELECT id FROM roles WHERE name='Super Admin'")
    const { id } = await insertUser(client, parsedEmail.data, hash, true)
    await changeRoles(client, id, [role.id])
  })
  console.log('Synthetic Super Admin created.')
} finally {
  await pool.end()
}
