import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
})
after(() => vite.close())
const { BillDetail } = await vite.ssrLoadModule('/src/modules/billing/BillDetail.jsx')

function render(status, permissions, receipts = []) {
  const bill = {
    status, billNo: 'B-TEST', patientNo: 'P-TEST', version: 2, receipts,
    items: [{ id: 'item', description: 'Example', quantity: 2, unitPrice: '5.05', amount: '10.10' }],
    total: '10.10', paid: '6.00', balance: '4.10',
  }
  return renderToStaticMarkup(createElement(BillDetail, { bill, permissions }))
}

test('draft editing and issuance require their respective permissions', () => {
  const edit = render('draft', ['bills.update'])
  assert.match(edit, /Add item/)
  assert.doesNotMatch(edit, /Issue bill/)
  const issue = render('draft', ['bills.issue'])
  assert.match(issue, /Issue bill/)
  assert.doesNotMatch(issue, /Add item/)
  assert.match(render('draft', ['bills.update', 'bills.issue']), /Issue bill/)
})

test('read-only detail shows server totals and receipts without payment controls', () => {
  const html = render('issued', ['bills.read'], [
    { id: 'receipt-test', amount: '6.00', method: 'demo', createdAt: '2026-01-01T00:00:00Z' },
  ])
  assert.match(html, /Total 10.10 .* Paid 6.00 .* Balance 4.10/)
  assert.match(html, /Receipt receipt-test/)
  assert.doesNotMatch(html, /Record payment|Reconcile bill|Issue bill|Add item/)
})

test('payment and reconciliation controls follow bill state', () => {
  const grants = ['bills.pay', 'bills.reconcile']
  assert.match(render('issued', grants), /Record payment/)
  assert.doesNotMatch(render('issued', grants), /Reconcile bill/)
  assert.match(render('paid', grants), /Reconcile bill/)
  assert.doesNotMatch(render('paid', grants), /Record payment/)
  assert.doesNotMatch(render('reconciled', grants), /Record payment|Reconcile bill/)
})
