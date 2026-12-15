import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { workspaceNavigation } from '../src/layouts/navigation.js'

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
})
after(() => vite.close())
const { ReportCharts } = await vite.ssrLoadModule('/src/modules/reports/ReportCharts.jsx')
const { Dashboard, ReportStatus, CapacityCards } = await vite.ssrLoadModule('/src/modules/reports/ReportsPage.jsx')
const render = (component, props) => renderToStaticMarkup(createElement(component, props))
const date = { from: '2024-02-29', to: '2024-02-29' }

test('current capacity preserves zero availability separately from activity totals', () => {
  const html = render(CapacityCards, { counts: { doctors: 12, beds: 18, available: 0 } })
  assert.match(html, /Doctors now<\/h2><strong>12/)
  assert.match(html, /Total beds now<\/h2><strong>18/)
  assert.match(html, /Available beds now<\/h2><strong>0/)
})

test('reports require the reporting grant', () => {
  const roles = ['Super Admin']
  assert.equal(workspaceNavigation(['reports.read'], roles).groups[0].items[0].path, '/admin/reports')
  assert.equal(workspaceNavigation([], roles).groups[0].items[0].path, null)
})

test('filter labels, loading, retry and empty states remain accessible', () => {
  const loading = render(Dashboard, { hospital: true, canExport: true })
  assert.match(loading, /Loading hospital report/)
  assert.match(loading, /Apply filters/)
  assert.match(loading, /Asia\/Kolkata/)
  assert.doesNotMatch(loading, /Export daily CSV/)
  const failure = render(ReportStatus, { error: 'Unavailable', loading: true })
  assert.match(failure, /role="alert"/)
  assert.match(failure, /Retry report/)
  assert.doesNotMatch(failure, /Loading/)
  assert.match(render(ReportCharts, { report: { totals: { appointments: 0 }, series: [] } }), /No activity/)
})

test('scoped charts omit withheld fields, show exact decimals and handle one bucket', () => {
  const totals = { revenue: '0.10' }
  const html = render(ReportCharts, { report: { totals, series: [{ ...date, ...totals }] } })
  assert.match(html, /0\.10/)
  assert.match(html, /Activity by period/)
  assert.doesNotMatch(html, /NaN|Infinity|specialty|Scheduled appointments|New registrations/)
})

test('department chart includes an escaped accessible table and exact counts', () => {
  const totals = { patients: 1, appointments: 2, revenue: '3.20' }
  const departments = [{ specialty: '<Example>', appointments: 2 }]
  const html = render(ReportCharts, { report: { totals, departments, series: [{ ...date, ...totals }] } })
  assert.match(html, /&lt;Example&gt;/)
  assert.match(html, /100\.0%/)
  assert.match(html, /Department summary/)
  assert.match(html, /role="img"/)
})
