/**
 * Account book: the pool's health, quota gates and selection order.
 *
 * Selection exists to answer one question per request: which subscription
 * should carry it. The order is deliberate —
 *   1. a manual pin, when the user chose an account;
 *   2. cache affinity, because a warm routing id is worth more than a few
 *      percent of quota headroom;
 *   3. the least-pressured usable account, so usage spreads naturally.
 * Nothing here performs I/O; the Host reports observations in.
 *
 * @module dsh-opencode-cache-router/accounts
 */

import { maxUsedPct } from './usage.js'

/** @returns {object} an empty book for the configured accounts. */
export function createBook(accounts = []) {
  const entries = {}
  for (const account of accounts) {
    entries[account.id] = {
      exhaustedUntil: null,
      authUntil: null,
      rateUntil: null,
      quarantine: {},
      lastUsedAt: null,
      lastError: null,
    }
  }
  return { entries }
}

function entryOf(book, id) {
  if (!book.entries[id]) {
    book.entries[id] = {
      exhaustedUntil: null,
      authUntil: null,
      rateUntil: null,
      quarantine: {},
      lastUsedAt: null,
      lastError: null,
    }
  }
  return book.entries[id]
}

/**
 * Why an account cannot carry this request right now.
 *
 * @returns {null | {kind: string, until: number|null}}
 */
export function blockedReason(book, accountId, model, now) {
  const entry = book.entries[accountId]
  if (!entry) return { kind: 'unknown-account', until: null }
  if (typeof entry.authUntil === 'number' && entry.authUntil > now) return { kind: 'auth', until: entry.authUntil }
  if (typeof entry.exhaustedUntil === 'number' && entry.exhaustedUntil > now) return { kind: 'exhausted', until: entry.exhaustedUntil }
  if (typeof entry.rateUntil === 'number' && entry.rateUntil > now) return { kind: 'rate-limit', until: entry.rateUntil }
  const until = typeof model === 'string' ? entry.quarantine[model] : undefined
  if (typeof until === 'number' && until > now) return { kind: 'model-quarantine', until }
  return null
}

/**
 * Choose the account for one request.
 *
 * @param {object} input
 * @param {object} input.book - mutable account book.
 * @param {readonly {id: string}[]} input.accounts - configured accounts.
 * @param {Record<string, {usage?: object}>} input.quota - per-account last usage read.
 * @param {Record<string, number>} input.warmHits - per-account hit ratio of this Session's route.
 * @param {Record<string, {tps?: number, ttftMs?: number}>} [input.speeds] - measured speed per account.
 * @param {string} input.model
 * @param {string} input.pin - `auto` or an account id.
 * @param {number} input.softLimitPct
 * @param {number} input.now
 * @returns {{accountId: string, reason: string} | null}
 */
export function selectAccount({ book, accounts, quota, warmHits = {}, speeds = {}, model, pin = 'auto', softLimitPct = 90, now }) {
  const usable = []
  for (const account of accounts) {
    if (blockedReason(book, account.id, model, now) !== null) continue
    const pct = maxUsedPct(quota[account.id]?.usage ?? null)
    usable.push({
      id: account.id,
      pct,
      lastUsedAt: book.entries[account.id]?.lastUsedAt ?? 0,
      warm: typeof warmHits[account.id] === 'number' ? warmHits[account.id] : null,
      tps: typeof speeds[account.id]?.tps === 'number' ? speeds[account.id].tps : null,
      ttftMs: typeof speeds[account.id]?.ttftMs === 'number' ? speeds[account.id].ttftMs : null,
    })
  }
  if (usable.length === 0) return null

  if (pin !== 'auto') {
    const pinned = usable.find((candidate) => candidate.id === pin)
    if (pinned) return { accountId: pinned.id, reason: 'pinned' }
  }

  const warm = usable
    .filter((candidate) => candidate.warm !== null)
    .sort((a, b) => b.warm - a.warm)
  if (warm.length > 0) return { accountId: warm[0].id, reason: 'cache-affinity' }

  const ordered = [...usable].sort((a, b) => {
    const pressure = (a.pct ?? 0) - (b.pct ?? 0)
    if (pressure !== 0) return pressure
    // Same quota pressure: prefer the account that measured faster, then the
    // one that has been idle longest.
    if (a.tps !== null && b.tps !== null && a.tps !== b.tps) return b.tps - a.tps
    if (a.ttftMs !== null && b.ttftMs !== null && a.ttftMs !== b.ttftMs) return a.ttftMs - b.ttftMs
    return a.lastUsedAt - b.lastUsedAt
  })
  const chosen = ordered[0]
  const overSoft = chosen.pct !== null && chosen.pct >= softLimitPct
  const faster = chosen.tps !== null && ordered.some((candidate) => candidate.id !== chosen.id && candidate.tps !== null && candidate.tps < chosen.tps)
  const reason = overSoft ? 'quota-pressure' : faster ? 'fastest-account' : 'least-used'
  return { accountId: chosen.id, reason }
}

/** Record that an account carried a request. */
export function noteUsed(book, accountId, now) {
  const entry = entryOf(book, accountId)
  entry.lastUsedAt = now
  // A successful call clears the previous failure label.
  entry.lastError = null
  entry.lastErrorCode = null
}

/** Authentication failed: stop sending to this account for `cooldownMs`. */
export function noteAuthFailure(book, accountId, { now, cooldownMs, message = null }) {
  const entry = entryOf(book, accountId)
  entry.authUntil = now + cooldownMs
  entry.lastError = message
}

/** Quota is spent: block until the reported window resets (or a fallback cooldown). */
export function noteExhausted(book, accountId, { now, until = null, fallbackMs = 30 * 60_000, message = null }) {
  const entry = entryOf(book, accountId)
  const target = typeof until === 'number' && until > now ? until : now + fallbackMs
  entry.exhaustedUntil = target
  entry.lastError = message
}

/**
 * The usage feed says the account is back under the limit: drop the quota gate
 * and remember when it happened, so the console can show "已恢复".
 */
export function clearExhausted(book, accountId, { now }) {
  const entry = book.entries[accountId]
  if (!entry) return false
  if (typeof entry.exhaustedUntil !== 'number' || entry.exhaustedUntil <= now) return false
  entry.exhaustedUntil = null
  entry.lastError = null
  entry.lastErrorCode = null
  entry.revivedAt = now
  return true
}

/** Transient throttling: skip this account for a short window. */
export function noteRateLimit(book, accountId, { now, retryAfterMs = 60_000 }) {
  const entry = entryOf(book, accountId)
  entry.rateUntil = now + Math.max(1000, retryAfterMs)
}

/** One model is broken on one account: keep the account, skip the model. */
export function quarantineModel(book, accountId, model, { now, ms }) {
  const entry = entryOf(book, accountId)
  entry.quarantine[model] = now + ms
}

/** Drop expired gates so the console does not show stale blocks. */
export function pruneBook(book, now) {
  for (const entry of Object.values(book.entries)) {
    if (typeof entry.authUntil === 'number' && entry.authUntil <= now) entry.authUntil = null
    if (typeof entry.exhaustedUntil === 'number' && entry.exhaustedUntil <= now) entry.exhaustedUntil = null
    if (typeof entry.rateUntil === 'number' && entry.rateUntil <= now) entry.rateUntil = null
    for (const [model, until] of Object.entries(entry.quarantine)) {
      if (typeof until !== 'number' || until <= now) delete entry.quarantine[model]
    }
  }
  return book
}

/** Human-readable state for the console. */
export function describeAccount(book, accountId, quota, now) {
  const entry = book.entries[accountId]
  const usage = quota[accountId]?.usage ?? null
  let state = 'ready'
  if (entry) {
    if (typeof entry.authUntil === 'number' && entry.authUntil > now) state = 'auth-blocked'
    else if (typeof entry.exhaustedUntil === 'number' && entry.exhaustedUntil > now) state = 'exhausted'
    else if (typeof entry.rateUntil === 'number' && entry.rateUntil > now) state = 'throttled'
  }
  return {
    state,
    usedPct: maxUsedPct(usage),
    usage,
    keyConfigured: typeof quota[accountId]?.configured === 'boolean' ? quota[accountId].configured : null,
    usageError: typeof quota[accountId]?.error === 'string' ? quota[accountId].error : null,
    checkedAt: quota[accountId]?.at ?? null,
    revivedAt: typeof entry.revivedAt === 'number' ? entry.revivedAt : null,
    lastUsedAt: entry?.lastUsedAt ?? null,
    blockedUntil: entry ? Math.max(entry.authUntil ?? 0, entry.exhaustedUntil ?? 0, entry.rateUntil ?? 0) || null : null,
    quarantinedModels: entry ? Object.keys(entry.quarantine) : [],
    lastError: entry?.lastError ?? null,
    errorCode: entry?.lastErrorCode ?? null,
  }
}
