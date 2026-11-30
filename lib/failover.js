/**
 * Failure classification for stream retries.
 *
 * The DSH LLM layer reports a structured `LlmFailure` (`code`, `status`,
 * `message`); providers that bypass it still arrive as an Error with a numeric
 * `status` or a message that names the condition. Classification decides
 * whether the account is broken (auth), used up (quota), throttled (rate
 * limit), or whether the request itself should just be retried.
 *
 * @module dsh-opencode-cache-router/failover
 */

export const FAILURE = Object.freeze({
  AUTH: 'auth',
  QUOTA: 'quota',
  RATE_LIMIT: 'rate-limit',
  TRANSPORT: 'transport',
  SERVER: 'server',
  UNKNOWN: 'unknown',
})

const AUTH_CODES = new Set([
  'AUTH',
  'AUTHENTICATION',
  'INVALID_CREDENTIAL',
  'MISSING_CREDENTIAL',
  'PERMISSION',
  'FORBIDDEN',
])
const QUOTA_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA', 'INSUFFICIENT_QUOTA', 'BILLING'])
const RATE_CODES = new Set(['RATE_LIMIT', 'TOO_MANY_REQUESTS', 'THROTTLED'])
const TRANSPORT_CODES = new Set(['TRANSPORT', 'TIMEOUT', 'STREAM_CLOSED', 'EMPTY_RESPONSE', 'ABORTED', 'NETWORK'])
const SERVER_CODES = new Set(['SERVER', 'MALFORMED_RESPONSE', 'OVERLOADED', 'UNAVAILABLE'])

const QUOTA_MESSAGE = /quota|insufficient|balance|payment required|used up|额度|配额/i
const AUTH_MESSAGE = /unauthori[sz]ed|invalid api key|invalid key|authentication|forbidden|api key/i
const RATE_MESSAGE = /rate ?limit|too many requests|throttl|限流|频繁/i

function codeOf(error) {
  const code = error?.code ?? error?.failure?.code
  return typeof code === 'string' ? code.toUpperCase() : null
}

function statusOf(error) {
  const status = error?.status ?? error?.failure?.status
  return typeof status === 'number' ? status : null
}

function retryAfterOf(error) {
  const value = error?.providerRetryAfterMs ?? error?.retryAfterMs
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * @param {unknown} error - the thrown value from a stream attempt.
 * @returns {{kind: string, code: string|null, status: number|null, retryAfterMs: number|null,
 *   retryable: boolean, message: string}}
 */
export function classifyFailure(error) {
  const code = codeOf(error)
  const status = statusOf(error)
  const message = error instanceof Error
    ? error.message
    : (typeof error?.message === 'string' ? error.message : String(error ?? 'unknown error'))
  const retryAfterMs = retryAfterOf(error)

  let kind = FAILURE.UNKNOWN
  if (code && AUTH_CODES.has(code)) kind = FAILURE.AUTH
  else if (code && QUOTA_CODES.has(code)) kind = FAILURE.QUOTA
  else if (code && RATE_CODES.has(code)) kind = FAILURE.RATE_LIMIT
  else if (code && TRANSPORT_CODES.has(code)) kind = FAILURE.TRANSPORT
  else if (code && SERVER_CODES.has(code)) kind = FAILURE.SERVER
  else if (status === 401 || status === 403) kind = AUTH_MESSAGE.test(message) || !QUOTA_MESSAGE.test(message) ? FAILURE.AUTH : FAILURE.QUOTA
  else if (status === 402) kind = FAILURE.QUOTA
  else if (status === 429) kind = QUOTA_MESSAGE.test(message) ? FAILURE.QUOTA : FAILURE.RATE_LIMIT
  else if (status !== null && status >= 500) kind = FAILURE.SERVER
  else if (QUOTA_MESSAGE.test(message)) kind = FAILURE.QUOTA
  else if (AUTH_MESSAGE.test(message)) kind = FAILURE.AUTH
  else if (RATE_MESSAGE.test(message)) kind = FAILURE.RATE_LIMIT

  const retryable = kind === FAILURE.QUOTA
    || kind === FAILURE.RATE_LIMIT
    || kind === FAILURE.SERVER
    || kind === FAILURE.TRANSPORT

  return { kind, code, status, retryAfterMs, retryable, message }
}

/** Whether switching accounts can plausibly fix this failure. */
export function switchable(kind) {
  return kind === FAILURE.QUOTA || kind === FAILURE.RATE_LIMIT || kind === FAILURE.AUTH
}
