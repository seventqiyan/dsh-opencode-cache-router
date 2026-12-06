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
 * How far back each window looks. A 5-hour window needs hours of history; a
 * monthly window needs days, otherwise one 1% step dominates the slope.
 */
export const WINDOW_LOOKBACK_MS = Object.freeze({
  rolling: 2 * 3_600_000,
  weekly: 24 * 3_600_000,
  monthly: 3 * 86_400_000,
})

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
export function projectWindow(history, key, { now = Date.now(), cap = 100, maxPoints = 12, maxAgeMs } = {}) {
  const lookback = typeof maxAgeMs === 'number' ? maxAgeMs : (WINDOW_LOOKBACK_MS[key] ?? 6 * 3_600_000)
  const usable = (Array.isArray(history) ? history : [])
    .filter((point) => point && typeof point.at === 'number' && typeof point[key] === 'number' && point.at <= now && now - point.at <= lookback)
    .slice(-maxPoints)
  if (usable.length < 2) return null
  const spanMs = usable[usable.length - 1].at - usable[0].at
  if (spanMs < 60_000) return null
  // Least squares slope over (hours, pct): a single outlier step cannot bend it
  // the way first-to-last would.
  const origin = usable[0].at
  let sumX = 0
  let sumY = 0
  let sumXY = 0
  let sumXX = 0
  for (const point of usable) {
    const x = (point.at - origin) / 3_600_000
    const y = point[key]
    sumX += x
    sumY += y
    sumXY += x * y
    sumXX += x * x
  }
  const count = usable.length
  const denominator = count * sumXX - sumX * sumX
  const ratePerHour = denominator === 0 ? 0 : (count * sumXY - sumX * sumY) / denominator
  const last = usable[usable.length - 1]
  const pct = last[key]
  if (!(ratePerHour > 0)) {
    return { pct, ratePerHour: 0, etaMs: null, spanMs, samples: count }
  }
  const remaining = Math.max(0, cap - pct)
  return {
    pct,
    ratePerHour,
    etaMs: remaining === 0 ? 0 : Math.round((remaining / ratePerHour) * 3_600_000),
    spanMs,
    samples: count,
  }
}

/**
 * Worst alert across the three windows: critical at 95% / soon-to-exhaust,
 * warning at 80%.
 *
 * @param {object|null} usage
 * @param {Record<string, object>} [projection]
 * @param {{now?: number, soonMs?: number}} [options]
 * @returns {{level: 'warn'|'crit', window: string, pct: number, etaMs: number|null} | null}
 */
export function alertFor(usage, projection = {}, { soonMs = 3_600_000 } = {}) {
  let worst = null
  for (const key of WINDOW_KEYS) {
    const pct = usage?.[key]?.pct
    if (typeof pct !== 'number') continue
    const etaMs = typeof projection?.[key]?.etaMs === 'number' ? projection[key].etaMs : null
    const level = pct >= 95 || (etaMs !== null && etaMs <= soonMs) ? 'crit' : pct >= 80 ? 'warn' : null
    if (level === null) continue
    const better = worst === null
      || (level === 'crit' && worst.level !== 'crit')
      || (level === worst.level && pct > worst.pct)
    if (better) worst = { level, window: key, pct, etaMs }
  }
  return worst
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
