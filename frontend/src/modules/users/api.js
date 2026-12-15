import { request } from '../../app/api.js'
const path = id => '/users/' + encodeURIComponent(id)
export const listUsers = (params, signal) => request({ url: '/users', params, signal })
export const listRoles = signal => request({ url: '/roles', signal })
export const createUser = data => request({ url: '/users', method: 'POST', data })
export const editUser = (id, data) => request({ url: path(id), method: 'PATCH', data })
export const assignRoles = (id, roleIds, version) => request({ url: path(id) + '/roles', method: 'PUT', data: { roleIds, version } })
export const changeStatus = (id, data) => request({ url: path(id) + '/actions', method: 'POST', data })
