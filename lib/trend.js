/**
 * Quota trend math: append snapshots, estimate consumption rate, project the
 * moment a window hits its cap.
 *
 * Points are plain objects `{at, rolling, weekly, monthly}` where the three
 * window values are percentages (0–100). The router records one point per
 * `/usage` refresh, so a trend needs at least two refreshes to say anything.
 *
 * @module dsh-opencode-cache-router/trend
 */

export const WINDOW_KEYS = Object.freeze(['rolling', 'weekly', 'monthly'])

/**
 * Append one snapshot, keeping the newest `max` points.
 *
 * @param {readonly object[]} history - existing points (oldest first).
 * @param {{at: number, rolling?: number|null, weekly?: number|null, monthly?: number|null}} point
 * @param {number} [max] - retention.
 * @returns {object[]} a new array; the input is never mutated.
 */
export function appendUsagePoint(history, point, max = 120) {
  const list = Array.isArray(history) ? [...history] : []
  if (!point || typeof point.at !== 'number') return list
  const clean = { at: point.at }
  for (const key of WINDOW_KEYS) {
    const value = point[key]
    clean[key] = typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  // Two refreshes inside the same second say nothing about a rate; keep one.
  const last = list[list.length - 1]
  if (last && Math.abs(last.at - clean.at) < 1000) list[list.length - 1] = clean
  else list.push(clean)
  return list.slice(-Math.max(2, max))
}

/**
 * Rate + ETA for one window.
 *
 * Uses the newest points that still fall inside `maxAgeMs` so a long-idle
 * account does not project a day-old slope onto today's usage.
 *
 * @param {readonly object[]} history
 * @param {'rolling'|'weekly'|'monthly'} key
 * @param {{now?: number, cap?: number, maxPoints?: number, maxAgeMs?: number}} [options]
 * @returns {{pct: number, ratePerHour: number, etaMs: number|null, spanMs: number, samples: number} | null}
 */
export function projectWindow(history, key, { now = Date.now(), cap = 100, maxPoints = 10, maxAgeMs = 6 * 3_600_000 } = {}) {
  const usable = (Array.isArray(history) ? history : [])
    .filter((point) => point && typeof point.at === 'number' && typeof point[key] === 'number' && point.at <= now && now - point.at <= maxAgeMs)
    .slice(-maxPoints)
  if (usable.length < 2) return null
  const first = usable[0]
  const last = usable[usable.length - 1]
  const spanMs = last.at - first.at
  if (spanMs < 60_000) return null
  const ratePerHour = ((last[key] - first[key]) / spanMs) * 3_600_000
  if (ratePerHour <= 0) {
    return { pct: last[key], ratePerHour: 0, etaMs: null, spanMs, samples: usable.length }
  }
  const remaining = Math.max(0, cap - last[key])
  return {
    pct: last[key],
    ratePerHour,
    etaMs: remaining === 0 ? 0 : Math.round((remaining / ratePerHour) * 3_600_000),
    spanMs,
    samples: usable.length,
  }
}

/**
 * All three windows at once, skipping ones without enough history.
 *
 * @param {readonly object[]} history
 * @param {object} [options] - forwarded to {@link projectWindow}.
 * @returns {Record<string, object>} e.g. `{rolling: {...}}`
 */
export function projectAll(history, options = {}) {
  const out = {}
  for (const key of WINDOW_KEYS) {
    const projection = projectWindow(history, key, options)
    if (projection !== null) out[key] = projection
  }
  return out
}
