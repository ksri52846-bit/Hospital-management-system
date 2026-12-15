import { randomUUID } from 'node:crypto'
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    Object.assign(this, { status, code })
  }
}
export const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
export const forbidden = () => new HttpError(403, 'FORBIDDEN', 'You do not have access to this action.')
export const invalid = message => new HttpError(422, 'INVALID_INPUT', message)
export const missing = () => new HttpError(404, 'NOT_FOUND', 'The requested resource was not found.')
export const conflict = message => new HttpError(409, 'CONFLICT', message)
export const send = (res, data, status = 200) => res.status(status).json({ data })
const unsupportedMedia = new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json with a supported charset and encoding.')
const requestErrors = new Map([
  ['entity.parse.failed', new HttpError(400, 'INVALID_JSON', 'The JSON request is malformed.')],
  ['entity.too.large', new HttpError(413, 'REQUEST_TOO_LARGE', 'The request is too large.')],
  ['charset.unsupported', unsupportedMedia],
  ['encoding.unsupported', unsupportedMedia],
  ['request.size.invalid', new HttpError(400, 'INVALID_REQUEST', 'The request body length is invalid.')],
  ['23505', conflict('A record with these values already exists.')],
])
const invalidPath = new HttpError(400, 'INVALID_REQUEST', 'The request path is malformed.')
const internalError = new HttpError(500, 'INTERNAL_ERROR', 'The request could not be completed.')

export function parse(schema, input) {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const { path, message } = parsed.error.issues[0]
  throw invalid(path.length ? path.join('.') + ': ' + message : message)
}
export function requestContext(req, res, next) {
  req.requestId = randomUUID()
  res.set({ 'X-Request-Id': req.requestId, 'Cache-Control': 'no-store' })
  next()
}
export function requireJson(req, _res, next) {
  if (!req.is('application/json')) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json.')
  next()
}
export function errorHandler(error, req, res, _next) {
  if (res.headersSent) {
    console.error(JSON.stringify({ event: 'response_interrupted', requestId: req.requestId }))
    res.destroy()
    return
  }
  const known = error instanceof HttpError ? error
    : error instanceof URIError && error.status === 400 ? invalidPath
    : requestErrors.get(error?.type ?? error?.code) ?? internalError
  if (known.status === 500) console.error(JSON.stringify({ event: 'request_failed', requestId: req.requestId }))
  res.status(known.status).json({ error: { code: known.code, message: known.message, requestId: req.requestId } })
}
