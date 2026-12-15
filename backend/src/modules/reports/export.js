import { HttpError } from '../../middleware/http.js'

export const maxRows = 10000
export const maxBytes = 5000000

function cell(value) {
  const text = String(value)
  const safe = /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function csv({ series, departments }) {
  const lines = []
  let bytes = 0
  function append(row) {
    const line = row.map(cell).join(',') + '\r\n'
    bytes += Buffer.byteLength(line)
    if (lines.length > maxRows || bytes > maxBytes) {
      throw new HttpError(413, 'REPORT_TOO_LARGE', 'Report exceeds the export limit. Select a shorter period.')
    }
    lines.push(line)
  }
  append(['Period start', 'Period end', 'Registrations', 'Appointments', 'Revenue', 'Specialty', 'Specialty appointments'])
  for (const row of series) append([row.from, row.to, row.patients, row.appointments, row.revenue, '', ''])
  for (const row of departments) append([series[0].from, series.at(-1).to, '', '', '', row.specialty, row.appointments])
  return lines.join('')
}
