import assert from 'node:assert/strict'
import test from 'node:test'
import { readResetToken } from '../src/modules/authentication/recovery.js'

test('password setup accepts a single complete token in the link fragment', () => {
  const token = 'a'.repeat(41) + '_-'
  assert.equal(readResetToken('#token=' + token), token)
  for (const fragment of ['', '#token=', '#token=short', '#token=' + token + 'x',
    '#token=' + token + '&token=' + token, '#token=' + ' '.repeat(43)]) {
    assert.equal(readResetToken(fragment), null)
  }
})
