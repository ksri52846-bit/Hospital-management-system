import axios from 'axios'

const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  allowAbsoluteUrls: false,
  withCredentials: true, timeout: 15000, headers: { 'X-CarePlus-Request': '1' },
})
client.interceptors.request.use(config => {
  const base = config.baseURL
  if (window.location.protocol !== 'https:' ||
      (base !== '/api/v1' && !/^https:\/\//i.test(base)) ||
      !URL.canParse(base, window.location.origin)) {
    throw new axios.AxiosError('CarePlus requires an HTTPS connection.', 'HTTPS_REQUIRED')
  }
  const api = new URL(base, window.location.origin)
  const target = new URL(client.getUri(config), window.location.origin)
  if (api.username || api.password || api.search || api.hash ||
      target.protocol !== 'https:' || target.origin !== api.origin) {
    throw new axios.AxiosError('CarePlus requires a valid HTTPS API URL.', 'HTTPS_REQUIRED')
  }
  return config
})
client.interceptors.response.use(response => {
  if (response.config.url === '/reports/export' && response.status === 200 &&
      response.headers['content-type']?.split(';')[0] === 'text/csv') return response
  if (response.status === 204 || (response.data && Object.hasOwn(response.data, 'data'))) return response
  throw new axios.AxiosError('Unexpected CarePlus response.', 'INVALID_API_RESPONSE', response.config, response.request, response)
})
let session
let revision = 0
let refreshFlight
let observe = () => {}
const withLock = work => navigator.locks ? navigator.locks.request('careplus-session', work) : work()
function publish(next, reason) {
  session = next
  observe(next?.user ?? null, reason)
}
export function subscribe(listener) {
  observe = listener
  return () => { observe = () => {} }
}
export function refresh() {
  if (refreshFlight) return refreshFlight
  const current = revision
  refreshFlight = withLock(async () => {
    try {
      const response = await client.post('/auth/refresh')
      if (current === revision) publish(response.data.data)
    } catch (error) {
      if (current === revision) publish(null, session ? 'expired' : null)
      throw error
    }
  }).finally(() => { refreshFlight = undefined })
  return refreshFlight
}
export function login(fields) {
  const current = ++revision
  return withLock(async () => {
    const response = await client.post('/auth/login', fields)
    if (current === revision) publish(response.data.data)
    return response.data.data
  })
}
export function logout() {
  ++revision
  return withLock(async () => {
    await client.post('/auth/logout')
    publish(null)
  })
}
export async function request(config) {
  const current = revision
  const identity = session?.user.id
  const token = session?.accessToken
  const send = async accessToken => (await client.request({
    ...config, headers: config.public ? {} : { ...config.headers, Authorization: 'Bearer ' + accessToken },
  })).data
  try {
    return await send(token)
  } catch (error) {
    if (config.public || error.response?.status !== 401 || !session || current !== revision) throw error
    if (session.accessToken === token) await refresh()
    if (current !== revision || session?.user.id !== identity) throw error
    return send(session.accessToken)
  }
}
export function errorMessage(error) {
  const response = error?.response
  const detail = response?.data?.error
  if (error?.code === 'HTTPS_REQUIRED') return 'Open CarePlus over HTTPS to continue.'
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return 'The request timed out. Check whether it completed before submitting again.'
  }
  if (error?.code === 'ERR_NETWORK') return 'Unable to connect to CarePlus. Check your connection and whether the service is running.'
  if (error?.code === 'INVALID_API_RESPONSE') return 'The server returned an unexpected response. Check the CarePlus API connection.'
  if (typeof detail?.message === 'string' && detail.code !== 'INTERNAL_ERROR') return detail.message
  if (response?.status === 502 || response?.status === 503 || response?.status === 504) {
    return 'The CarePlus API is temporarily unavailable.'
  }
  if (typeof detail?.requestId === 'string') return 'CarePlus encountered a server error. Request ID: ' + detail.requestId
  return 'CarePlus encountered an unexpected error.'
}
