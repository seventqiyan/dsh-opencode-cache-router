/**
 * Pure decision engine: given the prepared call, the session's stored state and
 * the plugin config, answer whether this dispatch keeps the current routing id,
 * rotates to a new one, or is left untouched.
 *
 * The engine never mutates state and never touches headers; the caller applies
 * the returned action. Keeping it pure is what makes the whole matrix testable
 * without a Host.
 *
 * @module dsh-opencode-cache-router/decision
 */

/** Every reason code the engine can return; the console groups by these. */
export const REASONS = Object.freeze({
  NOT_TARGET: 'not-target',
  AUX_CALL: 'aux-call',
  NO_SESSION: 'no-session',
  OBSERVE: 'observe',
  COEXISTENCE_GUARD: 'coexistence-guard',
  FOREIGN_HEADER: 'foreign-header',
  BOOTSTRAP: 'bootstrap',
  DEDUPE: 'dedupe',
  COOLDOWN: 'cooldown',
  IDLE: 'idle',
  WARM: 'warm',
  SETTLING: 'settling',
  PREFIX_CHANGE: 'prefix-change',
  SLOW_ROUTE: 'slow-route',
  CACHE_MISS: 'cache-miss',
})

/** Actions the caller understands. */
export const ACTIONS = Object.freeze({
  PASS: 'pass',
  KEEP: 'keep',
  CREATE: 'create',
  ROTATE: 'rotate',
})

/**
 * Latest measured hit ratio for one session.
 *
 * @param {readonly {hitPct?: number}[]} samples - oldest-first ring.
 * @returns {number | null} the newest hit ratio, or null without samples.
 */
export function lastHitPct(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return null
  const sample = samples[samples.length - 1]
  const value = sample?.hitPct
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Compare the request-owned header value against the two values this plugin
 * accepts: the Host default (`sessionId`) and our own last write.
 *
 * @param {string | null} headerValue - current `x-opencode-session` value.
 * @param {string | null | undefined} sessionId - Session id of this call.
 * @param {string | null | undefined} routeId - routing id stored for the Session.
 * @returns {'absent' | 'host-default' | 'own' | 'foreign'} classification.
 */
export function classifyHeader(headerValue, sessionId, routeId) {
  if (typeof headerValue !== 'string' || headerValue === '') return 'absent'
  if (typeof sessionId === 'string' && headerValue === sessionId) return 'host-default'
  if (typeof routeId === 'string' && headerValue === routeId) return 'own'
  return 'foreign'
}

/**
 * Decide one dispatch.
 *
 * @param {object} input
 * @param {ReturnType<import('./config.js').normalizeConfig>} input.config - effective config.
 * @param {string} input.provider - route key of the prepared call.
 * @param {string | null} input.sessionId - Session id, when the call carries one.
 * @param {string | undefined} input.purpose - auxiliary purpose of the call.
 * @param {string | null} input.headerValue - current header value before we act.
 * @param {{routeId: string, lastActivityAt: number, lastRotateAt: number | null, lastDecisionAt: number, samples: readonly {hitPct?: number}[]} | null} input.session - stored state.
 * @param {readonly {name: string}[]} input.conflicts - detected competitor plugins.
 * @param {number} input.now - epoch milliseconds.
 * @param {string | null} [input.forced] - a Host-side override, such as a
 *   rewritten prompt prefix, that makes this turn cold regardless of samples.
 * @returns {{action: string, reason: string, applied: boolean}} one decision.
 */
export function decide(input) {
  const { config, provider, sessionId, purpose, headerValue, session, conflicts, now, forced = null } = input
  const applied = config.mode === 'enabled'

  if (!config.providers.includes(provider)) {
    return { action: ACTIONS.PASS, reason: REASONS.NOT_TARGET, applied }
  }
  // Compaction, review and other auxiliary calls still leave through the same
  // gateway: without x-opencode-session OpenCode rejects them with
  // MissingSessionID. They only get a different routing policy (below): reuse
  // the existing route instead of rotating, because a rotation here would
  // throw away the prefix cache the next conversation turn depends on.
  const isAux = purpose !== undefined && purpose !== null
  if (typeof sessionId !== 'string' || sessionId === '') {
    return { action: ACTIONS.PASS, reason: isAux ? REASONS.AUX_CALL : REASONS.NO_SESSION, applied }
  }
  if (config.mode === 'observe') {
    return { action: ACTIONS.PASS, reason: REASONS.OBSERVE, applied }
  }
  if (conflicts.length > 0 && !config.allowCoexistence) {
    return { action: ACTIONS.PASS, reason: REASONS.COEXISTENCE_GUARD, applied }
  }

  const classification = classifyHeader(headerValue, sessionId, session?.routeId)
  if (classification === 'foreign' && config.foreignHeader !== 'override') {
    return { action: ACTIONS.PASS, reason: REASONS.FOREIGN_HEADER, applied }
  }

  if (isAux) {
    if (!session) return { action: ACTIONS.CREATE, reason: REASONS.AUX_CALL, applied }
    return { action: ACTIONS.KEEP, reason: REASONS.AUX_CALL, applied }
  }
  if (!session) {
    return { action: ACTIONS.CREATE, reason: REASONS.BOOTSTRAP, applied }
  }
  if (now - session.lastDecisionAt < config.decisionDedupeMs) {
    return { action: ACTIONS.KEEP, reason: REASONS.DEDUPE, applied }
  }
  if (session.lastRotateAt !== null && now - session.lastRotateAt < config.minRotationGapMs) {
    return { action: ACTIONS.KEEP, reason: REASONS.COOLDOWN, applied }
  }
  if (config.cacheTtlMs > 0 && now - session.lastActivityAt > config.cacheTtlMs) {
    return { action: ACTIONS.ROTATE, reason: REASONS.IDLE, applied }
  }
  if (forced === 'prefix-change') {
    return { action: ACTIONS.ROTATE, reason: REASONS.PREFIX_CHANGE, applied }
  }

  const hit = lastHitPct(session.samples)
  if (hit === null) {
    return { action: ACTIONS.KEEP, reason: REASONS.BOOTSTRAP, applied }
  }
  // One cold turn is not proof: a brand-new route always pays a full prefill,
  // and that prefill is exactly what makes the next turn warm. Rotating on the
  // first cold observation thrashes the route on every turn and never lets a
  // cache settle, so rotation waits for two consecutive cold samples.
  const streak = typeof session.coldStreak === 'number'
    ? session.coldStreak
    : (hit >= config.warmThresholdPct ? 0 : 1)
  if (streak >= 2) {
    return { action: ACTIONS.ROTATE, reason: REASONS.CACHE_MISS, applied }
  }
  if (hit >= config.warmThresholdPct) {
    return { action: ACTIONS.KEEP, reason: REASONS.WARM, applied }
  }
  // A cold route that is also slow is worth abandoning: a different routing id
  // lands on a different backend. A warm route is never rotated for speed,
  // because losing the prefix cache costs more than a few seconds of TTFT.
  if (config.speedGate !== false && typeof session.slowStreak === 'number' && session.slowStreak >= config.slowStreak) {
    return { action: ACTIONS.ROTATE, reason: REASONS.SLOW_ROUTE, applied }
  }
  return { action: ACTIONS.KEEP, reason: REASONS.SETTLING, applied }
}
