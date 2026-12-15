import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

export async function privateQuestion(label) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive terminal required.')
  // Discard all echo and cursor output. Do not retain command history.
  const silent = new Writable({ write(_chunk, _encoding, done) { done() } })
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 })
  const cancel = new AbortController()
  terminal.once('SIGINT', () => cancel.abort())
  terminal.once('close', () => cancel.abort())
  try {
    process.stdout.write(label)
    return await terminal.question('', { signal: cancel.signal })
  } finally {
    terminal.close()
    silent.end()
    process.stdout.write('\n')
  }
}
