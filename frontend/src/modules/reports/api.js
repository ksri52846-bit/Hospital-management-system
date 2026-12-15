import { request } from '../../app/api.js'

export async function capacity(signal) {
  const counts = async url => (await request({ url, params: { limit: 1 }, signal })).meta.counts
  const [doctors, wards] = await Promise.all([counts('/doctors'), counts('/wards')])
  return { doctors: doctors.total, beds: wards.beds, available: wards.available }
}

export function trends(params, signal) {
  return request({ url: '/reports/trends', params, signal })
}

export async function download({ from, to }, signal) {
  const content = await request({ url: '/reports/export', params: { from, to, type: 'csv' }, signal })
  if (signal.aborted) return
  if (typeof content !== 'string') throw new Error('Invalid report')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'careplus-' + from + '-' + to + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
