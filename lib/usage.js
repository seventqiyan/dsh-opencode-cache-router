/**
 * OpenCode Go quota: one HTTP read of `/usage` per account, parsed into the
 * three sharing windows the gateway reports.
 *
 * Real payload (verified against the live gateway):
 * `{ "usage": { "rolling": { "status": "ok", "percent": 37, "resetsAt": "…" },
 *               "weekly": { … }, "monthly": { … } } }`
 *
 * @module dsh-opencode-cache-router/usage
 */

export const WINDOWS = Object.freeze(['rolling', 'weekly', 'monthly'])

function windowOf(raw) {
  if (!raw || typeof raw !== 'object') return null
  const percent = Number(raw.percent)
  return {
    pct: Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : null,
    status: typeof raw.status === 'string' ? raw.status : null,
    resetsAt: typeof raw.resetsAt === 'string' ? raw.resetsAt : null,
  }
}

/**
 * @param {unknown} payload - decoded `/usage` response.
 * @returns {{rolling: object|null, weekly: object|null, monthly: object|null} | null}
 */
export function parseUsage(payload) {
  if (!payload || typeof payload !== 'object') return null
  const source = payload.usage && typeof payload.usage === 'object' ? payload.usage : payload
  const out = {}
  let seen = false
  for (const name of WINDOWS) {
    const parsed = windowOf(source[name])
    out[name] = parsed
    if (parsed) seen = true
  }
  return seen ? out : null
}

/** The most consumed window, or null when no percentage is known. */
export function maxUsedPct(usage) {
  if (!usage) return null
  let max = null
  for (const name of WINDOWS) {
    const pct = usage[name]?.pct
    if (typeof pct === 'number' && (max === null || pct > max)) max = pct
  }
  return max
}

/** Whether any window reports the plan as used up. */
export function isExhausted(usage, limitPct = 100) {
  if (!usage) return false
  for (const name of WINDOWS) {
    const entry = usage[name]
    if (!entry) continue
    if (typeof entry.pct === 'number' && entry.pct >= limitPct) return true
    if (typeof entry.status === 'string' && /limit|exhaust|block|denied|exceed/i.test(entry.status)) return true
  }
  return false
}

/** Epoch ms when the tightest exhausted window resets, if the gateway said so. */
export function resetAt(usage) {
  if (!usage) return null
  let best = null
  for (const name of WINDOWS) {
    const value = usage[name]?.resetsAt
    if (typeof value !== 'string') continue
    const at = Date.parse(value)
    if (!Number.isFinite(at)) continue
    if (best === null || at < best) best = at
  }
  return best
}

/**
 * Read one account's quota. Never throws: a failure is reported as `{error}`.
 *
 * @param {object} input
 * @param {string} input.baseURL - gateway base, without trailing slash.
 * @param {string} input.key - account API key.
 * @param {typeof fetch} [input.fetchImpl]
 * @param {AbortSignal} [input.signal]
 * @returns {Promise<{usage?: object, status?: number, error?: string, at: number}>}
 */
export async function fetchUsage({ baseURL, key, fetchImpl = fetch, signal, now = () => Date.now() }) {
  try {
    const response = await fetchImpl(`${baseURL}/usage`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      signal: signal ?? AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      return { status: response.status, error: `usage HTTP ${response.status}`, at: now() }
    }
    const body = await response.json()
    const usage = parseUsage(body)
    return usage ? { usage, status: response.status, at: now() } : { error: 'usage payload had no windows', at: now() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), at: now() }
  }
}
