import { request } from '../../app/api.js'

export const bills = (params, signal) => request({ url: '/bills', params, signal })
export const detail = (id, signal) => request({ url: '/bills/' + id, signal })
export const patients = (search, signal) => request({ url: '/patients', params: { search, status: 'active' }, signal })
export const submit = (suffix, data, method = 'POST') => request({ url: '/bills' + suffix, method, data })
