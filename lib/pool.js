/**
 * Warm routing-id pool.
 *
 * A routing id that was rotated away is not worthless: the backend still holds
 * that prefix cache, and a brand-new Session on the same account can adopt it
 * instead of paying a full prefill. Entries are parked on rotation and adopted
 * only when they were measured warm, are still fresh, and belong to the account
 * that will carry the request.
 *
 * @module dsh-opencode-cache-router/pool
 */

/**
 * @param {object} options
 * @param {number} options.maxEntries
 * @returns {object} pool with `park`, `adopt`, `prune`, `list`.
 */
export function createPool({ maxEntries = 20 } = {}) {
  /** @type {{accountId: string, routeId: string, hitPct: number, at: number}[]} */
  let entries = []

  return {
    /** Offer a rotated-away routing id for reuse. */
    park({ accountId, routeId, hitPct, at }) {
      if (typeof accountId !== 'string' || typeof routeId !== 'string') return null
      if (typeof hitPct !== 'number' || !Number.isFinite(hitPct)) return null
      entries = entries.filter((entry) => entry.routeId !== routeId)
      entries.push({ accountId, routeId, hitPct, at })
      if (entries.length > maxEntries) {
        entries.sort((a, b) => b.hitPct - a.hitPct || b.at - a.at)
        entries.length = maxEntries
      }
      return entries.length
    },

    /**
     * Take a warm id for a new Session, if one qualifies.
     *
     * @param {object} input
     * @param {string} input.accountId
     * @param {number} input.now
     * @param {number} input.minHitPct
     * @param {number} input.ttlMs
     * @returns {string | null}
     */
    adopt({ accountId, now, minHitPct, ttlMs }) {
      const candidates = entries
        .filter((entry) => entry.accountId === accountId)
        .filter((entry) => entry.hitPct >= minHitPct)
        .filter((entry) => now - entry.at <= ttlMs)
        .sort((a, b) => b.hitPct - a.hitPct || b.at - a.at)
      const chosen = candidates[0]
      if (!chosen) return null
      entries = entries.filter((entry) => entry.routeId !== chosen.routeId)
      return chosen.routeId
    },

    /** Forget entries that are too old or clearly cold. */
    prune({ now, ttlMs, minHitPct }) {
      entries = entries.filter((entry) => now - entry.at <= ttlMs && entry.hitPct >= minHitPct)
      return entries.length
    },

    list() {
      return entries.map((entry) => ({ ...entry }))
    },

    /** Restore persisted entries (already-validated shape). */
    restore(list) {
      if (!Array.isArray(list)) return
      entries = list
        .filter((entry) => entry && typeof entry.routeId === 'string' && typeof entry.accountId === 'string')
        .map((entry) => ({
          accountId: entry.accountId,
          routeId: entry.routeId,
          hitPct: typeof entry.hitPct === 'number' ? entry.hitPct : 0,
          at: typeof entry.at === 'number' ? entry.at : 0,
        }))
        .slice(-maxEntries)
    },
  }
}
