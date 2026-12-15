import tls from 'node:tls'
import { createInterface } from 'node:readline'
import { email as address } from '../../utils/validation.js'

const host = 'smtp.gmail.com'

export function developmentMailer(settings) {
  if (settings.NODE_ENV !== 'development' || settings.GMAIL_SMTP_APPROVED !== 'true') return null
  const sender = address.safeParse(settings.GMAIL_SMTP_USER)
  const password = settings.GMAIL_SMTP_APP_PASSWORD?.replaceAll(' ', '')
  if (!sender.success || !/^[a-zA-Z0-9]{16}$/.test(password ?? '')) return null
  return async ({ email, invitation, link }) => {
    const recipient = address.parse(email)
    const subject = invitation ? 'Set your CarePlus staff password' : 'Reset your CarePlus password'
    const body = [subject, '', link, '', 'This single-use link expires in 15 minutes.',
      'If you did not expect this message, contact your administrator.'].join('\r\n')
    const content = Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\r\n')
    const message = ['From: ' + sender.data, 'To: ' + recipient, 'Subject: ' + subject,
      'Date: ' + new Date().toUTCString(), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64', '', content, '.'].join('\r\n')

    // Gmail only, implicit TLS. Never include protocol replies or credentials in errors.
    const socket = tls.connect({ host, servername: host, port: 465, minVersion: 'TLSv1.2', rejectUnauthorized: true })
    const timeout = setTimeout(() => socket.destroy(new Error('SMTP timeout')), 10000)
    const lines = createInterface({ input: socket, crlfDelay: Infinity })
    const replies = lines[Symbol.asyncIterator]()
    async function exchange(command, expected) {
      if (command) socket.write(command + '\r\n')
      for (let count = 0; count < 50; count++) {
        const { value, done } = await replies.next()
        if (done || !value.startsWith(expected)) break
        if (value[3] === ' ') return
        if (value[3] !== '-') break
      }
      throw new Error('SMTP request failed')
    }
    try {
      await exchange(null, '220')
      await exchange('EHLO localhost', '250')
      const credentials = Buffer.from('\0' + sender.data + '\0' + password).toString('base64')
      await exchange('AUTH PLAIN ' + credentials, '235')
      await exchange('MAIL FROM:<' + sender.data + '>', '250')
      await exchange('RCPT TO:<' + recipient + '>', '250')
      await exchange('DATA', '354')
      await exchange(message, '250')
      socket.end('QUIT\r\n')
    } finally {
      clearTimeout(timeout)
      lines.close()
      socket.destroy()
    }
  }
}
