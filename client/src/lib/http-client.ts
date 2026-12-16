import axios, { AxiosHeaders, isAxiosError } from 'axios'
import { getAuthToken } from '#/lib/auth-token'
import { API_URL } from '#/lib/env'
import { API_ERROR_CODES } from '#/types/api'
import type { ApiErrorCode } from '#/types/api'

/** Every failed request rejects with this: status 0 means no response arrived. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | 'NETWORK_ERROR'
  readonly details: unknown

  constructor(
    status: number,
    code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const NETWORK_MESSAGE =
  'We couldn’t reach Pila. Check your connection and try again.'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isApiErrorCode = (value: unknown): value is ApiErrorCode =>
  API_ERROR_CODES.some((code) => code === value)

/** Reads the API's `{ error: { code, message, details } }` body, if that is what came back. */
const readErrorBody = (
  data: unknown,
): { code: ApiErrorCode; message: string; details: unknown } | null => {
  if (!isRecord(data) || !isRecord(data.error)) return null
  const { code, message, details } = data.error
  if (!isApiErrorCode(code) || typeof message !== 'string') return null
  return { code, message, details }
}

const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error
  if (!isAxiosError(error) || !error.response)
    return new ApiError(0, 'NETWORK_ERROR', NETWORK_MESSAGE)
  const { status, data } = error.response
  const body = readErrorBody(data)
  if (body) return new ApiError(status, body.code, body.message, body.details)
  return new ApiError(
    status,
    status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR',
    status >= 500
      ? 'Something went wrong on our side. Try again.'
      : error.message,
  )
}

/** Human message for any thrown value, for toasts and inline errors. */
export const errorMessage = (
  error: unknown,
  fallback = NETWORK_MESSAGE,
): string => (error instanceof ApiError ? error.message : fallback)

/** First message per field of a VALIDATION_ERROR (zod's flattened details); empty otherwise. */
export const validationErrors = (
  error: unknown,
): Partial<Record<string, string>> => {
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR')
    return {}
  const { details } = error
  if (!isRecord(details) || !isRecord(details.fieldErrors)) return {}
  const fields: Partial<Record<string, string>> = {}
  for (const [field, messages] of Object.entries(details.fieldErrors)) {
    if (Array.isArray(messages) && typeof messages[0] === 'string')
      fields[field] = messages[0]
  }
  return fields
}

let onUnauthorized: () => void = () => undefined

/** Called when a signed-in request gets 401 (expired or revoked token). */
export const setUnauthorizedHandler = (handler: () => void): void => {
  onUnauthorized = handler
}

export const http = axios.create({
  baseURL: `${API_URL}/v1`,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
})

http.interceptors.request.use((config) => {
  const token = getAuthToken()
  if (token) {
    const headers = AxiosHeaders.from(config.headers)
    headers.set('Authorization', `Bearer ${token}`)
    config.headers = headers
  }
  return config
})

http.interceptors.response.use(undefined, (error: unknown) => {
  const apiError = toApiError(error)
  // A wrong OTP is also a 401, but that request carries no token.
  const hadToken =
    isAxiosError(error) &&
    AxiosHeaders.from(error.config?.headers).has('Authorization')
  if (apiError.status === 401 && hadToken) onUnauthorized()
  return Promise.reject(apiError)
})

/* ---------- idempotency ---------- */

const randomKey = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // randomUUID needs a secure context; plain-http LAN testing does not have one.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const pendingKeys = new Map<string, { body: string; key: string }>()

/**
 * Idempotency-Key for a money-moving request. Retrying the same request
 * (after a timeout or 5xx) reuses the key so the server can't run it twice;
 * a different body gets a new key.
 */
export const idempotencyKey = (scope: string, body: unknown): string => {
  const signature = JSON.stringify(body)
  const existing = pendingKeys.get(scope)
  if (existing?.body === signature) return existing.key
  const key = randomKey()
  pendingKeys.set(scope, { body: signature, key })
  return key
}

/**
 * Keep the key only while the outcome is unknown (no response, 5xx, or still
 * in progress); after a definite answer the next attempt is a new request.
 */
export const settleIdempotencyKey = (scope: string, error?: unknown): void => {
  const unknownOutcome =
    error instanceof ApiError &&
    (error.status === 0 ||
      error.status >= 500 ||
      error.code === 'IDEMPOTENCY_IN_PROGRESS')
  if (!unknownOutcome) pendingKeys.delete(scope)
}
