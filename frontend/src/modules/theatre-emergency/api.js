import { request } from '../../app/api.js'

export const list = (resource, params, signal) => request({ url: '/' + resource, params, signal })
export const save = (path, data, method = 'POST') => request({ url: '/' + path, method, data })
