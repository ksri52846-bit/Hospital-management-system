import { spawn } from 'node:child_process'
import { readEnvironment } from '../src/config/environment.js'
import { loopbackListener, reportListener } from '../src/config/listener.js'

const settings = readEnvironment(process.env)
if (process.argv.includes('--local-ui')) {
  if (settings.NODE_ENV !== 'development') throw new Error('Local UI requires development mode.')
  settings.CORS_ORIGIN = `https://127.0.0.1:${settings.PORT}`
  process.env.CORS_ORIGIN = settings.CORS_ORIGIN
}
const listener = await loopbackListener(settings)
if (listener === 'occupied') {
  reportListener(settings.PORT, listener)
} else {
  await import('./start-local-postgres.js')
  if (!process.exitCode && listener === 'careplus') {
    reportListener(settings.PORT, listener)
  } else if (!process.exitCode && process.argv.includes('--once')) {
    await import('../src/server.js')
  } else if (!process.exitCode) {
    const watch = process.platform === 'win32' ? ['--watch-path=src', '--watch-path=scripts'] : ['--watch']
    const watcher = spawn(process.execPath, [
      // Inherit the loaded environment so Node does not watch .env.postgres writes.
      '--use-system-ca', ...watch, 'scripts/dev.js', '--once',
    ], {
      stdio: 'inherit',
    })
    watcher.once('error', () => {
      console.error('Could not start the CarePlus API watcher.')
      process.exitCode = 1
    })
    watcher.once('exit', code => { process.exitCode = code ?? 1 })
    process.once('SIGTERM', () => watcher.kill('SIGTERM'))
  }
}
