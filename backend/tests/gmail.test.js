import assert from 'node:assert/strict'
import { duplexPair } from 'node:stream'
import test from 'node:test'
import tls from 'node:tls'
import { developmentMailer } from '../src/modules/authentication/gmail.js'

test('development SMTP requires acceptance of the full message and rejects authentication failures', async t => {
  const deliver = developmentMailer({ NODE_ENV: 'development', GMAIL_SMTP_APPROVED: 'true',
    GMAIL_SMTP_USER: 'sender@example.invalid', GMAIL_SMTP_APP_PASSWORD: 'x'.repeat(16) })
  const message = { email: 'staff@example.invalid', invitation: true, link: 'https://localhost/reset-password#token=synthetic' }
  const [client, peer] = duplexPair()
  t.after(() => peer.destroy())
  const connect = t.mock.method(tls, 'connect', options => {
    assert.equal(options.servername, 'smtp.gmail.com')
    assert.equal(options.rejectUnauthorized, true)
    assert.equal(options.port, 465)
    return client
  })
  const replies = ['250-localhost\r\n250 AUTH PLAIN', '235 ok', '250 ok', '250 ok', '354 continue', '250 accepted']
  let content
  peer.on('data', chunk => {
    if (!replies.length) return
    if (replies.length === 1) content = chunk.toString()
    peer.write(replies.shift() + '\r\n')
  })
  peer.write('220 ready\r\n')
  await deliver(message)
  assert.match(content, /Subject: Set your CarePlus staff password/)
  assert.ok(Buffer.from(content.split('\r\n\r\n')[1], 'base64').toString().includes(message.link))
  const [other, rejected] = duplexPair()
  t.after(() => rejected.destroy())
  connect.mock.mockImplementation(() => other)
  rejected.write('220 ready\r\n250 AUTH PLAIN\r\n535 denied\r\n')
  await assert.rejects(deliver(message), /SMTP request failed/)
})
