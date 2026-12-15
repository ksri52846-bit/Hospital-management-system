import { request } from '../../app/api.js'

export const list = (resource, params, signal) => request({ url: '/' + resource, params, signal })
export const slots = (id, signal) => request({ url: '/doctors/' + id + '/slots', signal })
export const save = (path, method, data) => request({ url: '/' + path, method, data })
