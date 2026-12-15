import { z } from 'zod'

const seconds = z.coerce.number().int().positive().max(2147483647)
const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ })
const timeZone = z.string().refine(value => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return value === 'UTC' || value.includes('/')
  } catch {
    return false
  }
})
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: postgresUrl,
  REPORT_DATABASE_URL: postgresUrl.optional(),
  JWT_SECRET: z.string().min(43),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOSPITAL_TIME_ZONE: timeZone.default('UTC'),
  CORS_ORIGIN: z.url({ protocol: /^https$/ }).refine(value => new URL(value).origin === value),
  BCRYPT_COST: z.coerce.number().int().min(10).max(16),
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(72),
  ACCESS_TOKEN_SECONDS: seconds.max(900),
  SESSION_SECONDS: seconds,
  REMEMBER_SESSION_SECONDS: seconds.optional(),
  GMAIL_SMTP_APPROVED: z.enum(['true', 'false']).default('false'),
  GMAIL_SMTP_USER: z.string().optional(),
  GMAIL_SMTP_APP_PASSWORD: z.string().optional(),
})

export function readMigrationDatabaseUrl(env) {
  const result = postgresUrl.safeParse(env.MIGRATION_DATABASE_URL)
  if (!result.success) throw new Error('Invalid settings: MIGRATION_DATABASE_URL')
  return result.data
}

export function readEnvironment(env) {
  const result = schema.safeParse(env)
  if (!result.success) throw new Error('Invalid settings: ' + result.error.issues.map(({ path }) => path.join('.')).join(', '))
  if (result.data.REPORT_DATABASE_URL) {
    const app = new URL(result.data.DATABASE_URL)
    const reader = new URL(result.data.REPORT_DATABASE_URL)
    const target = url => [url.hostname, url.port || '5432', url.pathname].join('|')
    const override = url => ['user', 'host', 'port', 'database', 'dbname', 'options'].some(key => url.searchParams.has(key))
    if (target(app) !== target(reader) || !reader.username || !reader.pathname.slice(1) ||
        decodeURIComponent(reader.username) === decodeURIComponent(app.username) || override(reader) || override(app)) {
      throw new Error('REPORT_DATABASE_URL requires a separate login on the application database.')
    }
  }
  return result.data
}
