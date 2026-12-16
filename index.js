/**
 * dsh-opencode-cache-router — Host half (combined account + cache router).
 *
 * One request goes through four decisions, all owned here:
 *   1. which subscription carries it (global, because the gateway resolves one
 *      API key per provider route — switching is a mirror of that key);
 *   2. whether its routing id stays warm (rotated only when the measured cache
 *      stayed cold, the prompt prefix was rewritten, or a cold route is slow);
 *   3. what happens when it fails before the first token (classify, quarantine,
 *      switch account, retry the same call);
 *   4. what the console may see (counters, quota, tokens, cost — never keys).
 *
 * @module dsh-opencode-cache-router
 */

import { homedir } from 'node:os'
import { readFileSync, renameSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { clearExhausted, describeAccount, noteAuthFailure, noteExhausted, noteRateLimit, noteUsed, pruneBook, quarantineModel, selectAccount, createBook } from './lib/accounts.js'
import { createAccountState } from './lib/account-state.js'
import { fetchCatalog, toProviderModels } from './lib/catalog.js'
import { normalizeConfig } from './lib/config.js'
import { detectConflicts } from './lib/conflicts.js'
import { estimateCost, priceOf, summarizeUsage } from './lib/cost.js'
import { ACTIONS, classifyHeader, decide, lastHitPct } from './lib/decision.js'
import { classifyFailure, FAILURE } from './lib/failover.js'
import { createStatusHandler, statusRouteAuth } from './lib/http.js'
import { createMeter, newRouteId } from './lib/metrics.js'
import { alertFor, appendUsagePoint, projectAll } from './lib/trend.js'
import { installCommand, isNewer } from './lib/update.js'
import { createPool } from './lib/pool.js'
import { fingerprint, prefixChange } from './lib/prefix.js'
import { aggregateReport, fetchReport } from './lib/report.js'
import { createState } from './lib/state.js'
import { buildStatus, maskSession } from './lib/status.js'
import { fetchUsage, isExhausted, maxUsedPct, resetAt } from './lib/usage.js'

/** The relay routing header this plugin owns. */
export const HEADER = 'x-opencode-session'
/** Package version stamped into the status document. */
export const PLUGIN_VERSION = '0.7.6'
/** Status endpoint the Settings page reads. */
export const STATUS_PATH = '/opencode-cache-router/status'
/**
 * Label every model selector shows for this route. The provider key itself is
 * an identifier and must not change, but pi-ai hands this label to each
 * selector through `providerInfo()`, and a rename re-registers the adapter, so
 * it applies without a restart.
 */
export const PROVIDER_DISPLAY_NAME = 'OPENCODE-GO路由'

const CONFIG_KEYS = new Set([
  'providerId', 'baseURL', 'apiKeyRef', 'accounts', 'activeAccount', 'autoSwitch',
  'usageRefreshMs', 'usageStaleMs', 'exhaustedPct', 'softLimitPct', 'authCooldownMs',
  'modelQuarantineMs', 'rateLimitCooldownMs', 'maxStreamAttempts', 'fallback',
  'providers', 'mode', 'warmThresholdPct', 'minRotationGapMs', 'cacheTtlMs', 'maxSamples',
  'decisionDedupeMs', 'maxSessions', 'statePath', 'foreignHeader', 'allowCoexistence',
  'consoleRefreshMs', 'competitorCheckMs', 'speedGate', 'slowTtftMs', 'slowTps', 'slowStreak',
  'prefixTracking', 'poolEnabled', 'poolMinHitPct', 'poolTtlMs', 'poolMaxEntries',
  'catalogSync', 'catalogRefreshMs', 'modelFilter', 'preferPrimary', 'primaryAccount', 'reportUrl', 'reportRange', 'reportRefreshMs', 'debug',
])

const RECENT_LIMIT = 100

function textOf(error) {
  if (error instanceof Error) return error.message
  try {
    return String(error)
  } catch {
    return 'unknown error'
  }
}

function dshHome() {
  const fromEnv = process.env.DSH_HOME
  return typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : join(homedir(), '.dsh')
}

function sessionKeyOf(accountId, sessionId) {
  return accountId ? `${accountId}::${sessionId}` : sessionId
}

/**
 * Routing core without the Host. `apply` wires it to Cordis; tests drive it.
 *
 * @param {object} options
 * @param {object} options.config - normalized config.
 * @param {ReturnType<typeof createState>} options.store - session state.
 * @param {object} [options.accountState] - account book + quota cache.
 * @param {object} [options.credentials] - DSH credentials service.
 * @param {(options: object) => AsyncIterable<object>} [options.llmStream] - full-pipeline re-dispatch.
 * @param {(ns: string, ops: object[]) => Promise<void>} [options.mutateSettings] - catalog sync write.
 * @param {() => number} [options.now]
 * @param {() => string} [options.routeIdFactory]
 * @param {(message: string) => void} [options.warn]
 * @returns {object} the router.
 */
/** Read a header from either a Fetch Headers instance or a plain object. */
function headerOf(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') return headers.get(name)
  const lower = String(name).toLowerCase()
  const direct = headers[name] ?? headers[lower]
  return direct === undefined ? null : direct
}

export function createRouter({
  config: initialConfig,
  rawConfig = null,
  store,
  accountState = null,
  credentials = null,
  llmStream = null,
  mutateSettings = null,
  persistConfig = null,
  now = () => Date.now(),
  routeIdFactory = newRouteId,
  usageFetcher = fetchUsage,
  resolveProfilePatch = null,
  describeSettings = null,
  getRoutes = null,
  warn = () => {},
}) {
  // A plugin may activate before the credentials service is registered (or be
  // hot-reloaded with a fresh context). Read the service on every use so a
  // late-registered service is picked up without a full restart.
  const credentialServiceNow = typeof credentials === 'function'
    ? credentials
    : () => credentials
  let config = initialConfig
  let raw = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {}
  const startedAt = now()
  const recent = []
  const wiring = { headers: false, stream: false, web: false }
  const book = accountState?.book ?? createBook(config.accounts)
  const quota = accountState?.quota ?? {}
  const usageHistory = accountState?.history ?? {}
  let pool = createPool({ maxEntries: config.poolMaxEntries })
  const catalog = { models: [], updatedAt: null, etag: null, error: null, synced: false }
  const report = { range: config.reportRange, data: null, accounts: [], updatedAt: null, error: null }
  const pending = new Map()

  let conflictPackages = []
  let conflictCheckedAt = null
  let errorMessage = null
  let diagnostics = { duplicateRows: 0, profilePatch: null }
  let updateInfo = null
  let routesCache = { at: 0, value: null }

  /** Cached view of the providers/models DSH currently offers (30 s TTL). */
  function routesSnapshot() {
    if (typeof getRoutes !== 'function') return { providers: [], models: [] }
    if (now() - routesCache.at < 30_000) return routesCache.value
    let value = { providers: [], models: [] }
    try { value = getRoutes() ?? value } catch { /* keep the empty view */ }
    routesCache = { at: now(), value }
    return value
  }
  let activeId = accountState?.state?.activeId ?? (config.activeAccount !== 'auto' ? config.activeAccount : null)
  let mirroredKey = null
  let mirroredRef = null
  let mirroredAccount = null
  let refreshing = null

  function setError(error) {
    errorMessage = textOf(error)
    warn(`request failed: ${errorMessage}`)
  }

  function touchAccounts() {
    accountState?.touch?.()
  }

  function pushRecent(entry) {
    recent.unshift(entry)
    if (recent.length > RECENT_LIMIT) recent.length = RECENT_LIMIT
  }

  async function keyOf(accountId) {
    const service = credentialServiceNow()
    if (!service || typeof service.resolve !== 'function') return null
    const account = config.accounts.find((entry) => entry.id === accountId)
    if (!account) return null
    try {
      const resolved = await service.resolve(account.keyRef)
      return typeof resolved?.value === 'string' && resolved.value !== '' ? resolved.value : null
    } catch (error) {
      warn(`credential ${account.keyRef} could not be resolved: ${textOf(error)}`)
      return null
    }
  }

  /** Point the provider's credential reference at one account's key. */
  async function mirror(accountId) {
    if (accountId === null) return false
    // The reference is part of the memory: a configuration change moves where
    // the provider reads its key, and the same key must be written again there.
    const ref = config.apiKeyRef
    if (mirroredAccount === accountId && mirroredRef === ref) return true
    const key = await keyOf(accountId)
    if (key === null) return false
    const service = credentialServiceNow()
    if (!service || typeof service.set !== 'function') return false
    if (key === mirroredKey && mirroredRef === ref) {
      // Same key already written: no need to touch the store, but the active
      // account still moves (two accounts can legitimately share a key).
      mirroredAccount = accountId
      activeId = accountId
      if (accountState?.state) accountState.state.activeId = accountId
      return true
    }
    try {
      await service.set(ref, key)
      mirroredKey = key
      mirroredRef = ref
      mirroredAccount = accountId
      activeId = accountId
      if (accountState?.state) accountState.state.activeId = accountId
      touchAccounts()
      return true
    } catch (error) {
      warn(`could not mirror ${accountId} into ${config.apiKeyRef}: ${textOf(error)}`)
      return false
    }
  }

  async function refreshUsage(accountIds = null) {    if (refreshing) return refreshing
    refreshing = (async () => {
      const targets = accountIds ?? config.accounts.map((account) => account.id)
      for (const accountId of targets) {
        const key = await keyOf(accountId)
        if (key === null) {
          quota[accountId] = { error: 'no-key', at: now(), configured: false }
          continue
        }
        const result = await usageFetcher({ baseURL: config.baseURL, key, fetchImpl: fetch, now })
        quota[accountId] = { ...result, configured: true }
        if (result.usage) {
          usageHistory[accountId] = appendUsagePoint(usageHistory[accountId], {
            at: now(),
            rolling: result.usage.rolling?.pct ?? null,
            weekly: result.usage.weekly?.pct ?? null,
            monthly: result.usage.monthly?.pct ?? null,
          })
        }
        if (result.usage && isExhausted(result.usage, config.exhaustedPct)) {
          noteExhausted(book, accountId, {
            now: now(),
            until: resetAt(result.usage),
            fallbackMs: config.usageRefreshMs,
            message: 'quota window is at 100%',
          })
        } else if (result.usage) {
          // The window moved back under the limit (typically after a reset):
          // put the account back into the pool without waiting for the gate.
          clearExhausted(book, accountId, { now: now() })
        }
      }
      pruneBook(book, now())
      touchAccounts()
      return quota
    })()
    try {
      return await refreshing
    } finally {
      refreshing = null
    }
  }

  /**
   * Token-weighted decode speed: total output tokens over total decode time,
   * reconstructed from the per-sample rates. Small replies are excluded because
   * the gateway can deliver them in one batch and their rate says nothing about
   * real decode speed; weighting keeps one outlier from moving the number.
   */
  function weightedTps(samples) {
    let tokens = 0
    let seconds = 0
    for (const sample of samples) {
      const out = sample.outputTokens ?? 0
      const rate = sample.throughputTps
      if (out <= 0 || typeof rate !== 'number' || rate <= 0) continue
      tokens += out
      seconds += out / rate
    }
    return tokens > 0 && seconds > 0 ? Math.round((tokens / seconds) * 10) / 10 : null
  }

  function medianOf(values) {
    if (values.length === 0) return null
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  }

  function accountSpeeds() {
    const speeds = {}
    for (const [key, record] of Object.entries(store.view().sessions)) {
      const index = key.indexOf('::')
      if (index < 0) continue
      const accountId = key.slice(0, index)
      const recent = (record.samples ?? []).slice(-10)
      if (recent.length === 0) continue
      const reliable = recent.filter((sample) => (sample.outputTokens ?? 0) >= 8)
      const ttft = recent.map((sample) => sample.ttftMs).filter((value) => typeof value === 'number')
      const entry = speeds[accountId] ?? { tps: [], ttft: [] }
      const rate = weightedTps(reliable)
      if (rate !== null) entry.tps.push(rate)
      entry.ttft.push(...ttft)
      speeds[accountId] = entry
    }
    return Object.fromEntries(Object.entries(speeds).map(([id, entry]) => [id, {
      tps: medianOf(entry.tps),
      ttftMs: medianOf(entry.ttft),
    }]))
  }

  function isEnabled(accountId) {
    const account = config.accounts.find((entry) => entry.id === accountId)
    return account ? account.enabled !== false : false
  }

  function usable(accountId) {
    const entry = book.entries[accountId]
    if (!entry) return false
    return !((entry.authUntil ?? 0) > now())
  }

  /**
   * Keep the active account while it is healthy and below the soft limit;
   * otherwise pick the least-pressured (then fastest) usable one and mirror it.
   */
  async function pickActive({ exclude = new Set(), force = false, reason = 'auto' } = {}) {
    if (config.accounts.length === 0) return { accountId: null, reason: 'no-accounts' }
    const pins = config.activeAccount !== 'auto' ? config.activeAccount : (accountState?.state?.activeId ?? null)
    const current = activeId ?? pins
    const currentPct = current ? maxUsedPct(quota[current]?.usage ?? null) : null
    const currentUsable = current !== null && !exclude.has(current) && usable(current) && isEnabled(current)
    const currentSaturated = isExhausted(quota[current]?.usage ?? null, config.exhaustedPct)
      || (config.autoSwitch !== false && currentPct !== null && currentPct >= config.softLimitPct)
    const manualPin = accountState?.state?.activeId ?? null
    if (config.activeAccount === 'auto' && config.preferPrimary !== false && !force && manualPin === null) {
      const primaryId = config.primaryAccount
        || config.accounts.find((account) => account.enabled !== false)?.id
      if (primaryId && primaryId !== current && !exclude.has(primaryId) && usable(primaryId) && isEnabled(primaryId)) {
        const pct = maxUsedPct(quota[primaryId]?.usage ?? null)
        if (pct === null || pct < config.softLimitPct) {
          const ok = await mirror(primaryId)
          if (ok) return { accountId: primaryId, reason: 'primary-recovered' }
        }
      }
    }
    if (!force && currentUsable && !currentSaturated) {
      const ok = await mirror(current)
      if (ok) return { accountId: current, reason: 'keep-active' }
    }
    const candidates = config.accounts.filter((account) => account.enabled !== false && !exclude.has(account.id))
    const selection = selectAccount({
      book,
      accounts: candidates,
      quota,
      speeds: accountSpeeds(),
      model: '',
      pin: 'auto',
      softLimitPct: config.softLimitPct,
      now: now(),
    })
    if (!selection) return { accountId: null, reason: 'no-usable-account' }
    const ok = await mirror(selection.accountId)
    if (!ok) {
      // Without a writable credential store the provider keeps whatever key it
      // already had; routing still works, only the account cannot change.
      return { accountId: selection.accountId, reason: `${selection.reason}-unmirrored` }
    }
    return selection
  }

  function recordFailure(accountId, failure, model) {
    if (!accountId) return
    const at = now()
    if (failure.kind === FAILURE.AUTH) {
      noteAuthFailure(book, accountId, { now: at, cooldownMs: config.authCooldownMs, message: failure.message })
      book.entries[accountId].lastErrorCode = failure.authKind ?? 'auth'
    } else if (failure.kind === FAILURE.QUOTA) {
      noteExhausted(book, accountId, {
        now: at,
        until: resetAt(quota[accountId]?.usage ?? null),
        fallbackMs: config.rateLimitCooldownMs,
        message: failure.message,
      })
      book.entries[accountId].lastErrorCode = 'quota'
    } else if (failure.kind === FAILURE.RATE_LIMIT) {
      noteRateLimit(book, accountId, { now: at, retryAfterMs: failure.retryAfterMs ?? config.rateLimitCooldownMs })
      book.entries[accountId].lastErrorCode = 'rate-limit'
    } else if (failure.kind === FAILURE.SERVER || failure.kind === FAILURE.UNKNOWN) {
      quarantineModel(book, accountId, model, { now: at, ms: config.modelQuarantineMs })
    }
    touchAccounts()
  }

  function applyDecision({ provider, model, sessionId, accountId, sessionKey, session, headers, decision, fp }) {
    const at = now()
    const canApply = decision.applied === true
    let routeId = null
    if (canApply && decision.action !== ACTIONS.PASS) {
      if (decision.action === ACTIONS.CREATE) {
        const adopted = config.poolEnabled
          ? pool.adopt({ accountId: accountId ?? 'default', now: at, minHitPct: config.poolMinHitPct, ttlMs: config.poolTtlMs })
          : null
        routeId = adopted ?? routeIdFactory()
        store.put(sessionKey, {
          routeId,
          accountId,
          createdAt: at,
          lastActivityAt: at,
          lastRotateAt: null,
          lastDecisionAt: at,
          rotations: 0,
          samples: [],
          coldStreak: 0,
          slowStreak: 0,
          expectPrefill: true,
          prefix: fp ?? null,
          lastDecision: { action: decision.action, reason: decision.reason, at },
        })
        headers.set(HEADER, routeId)
        if (adopted) decision.reason = 'pool-adopt'
      } else if (decision.action === ACTIONS.ROTATE) {
        if (session) {
          if (config.poolEnabled && typeof lastHitPct(session.samples) === 'number') {
            pool.park({
              accountId: accountId ?? 'default',
              routeId: session.routeId,
              hitPct: lastHitPct(session.samples),
              at,
            })
          }
          routeId = routeIdFactory()
          session.routeId = routeId
          session.accountId = accountId
          session.rotations = (session.rotations ?? 0) + 1
          session.lastRotateAt = at
          session.lastDecisionAt = at
          session.lastActivityAt = at
          session.coldStreak = 0
          session.slowStreak = 0
          session.expectPrefill = true
          session.prefix = fp ?? session.prefix ?? null
          session.lastDecision = { action: decision.action, reason: decision.reason, at }
          store.put(sessionKey, session)
          headers.set(HEADER, routeId)
        }
      } else if (decision.action === ACTIONS.KEEP && session) {
        session.lastDecisionAt = at
        session.lastDecision = { action: decision.action, reason: decision.reason, at }
        session.prefix = fp ?? session.prefix ?? null
        store.put(sessionKey, session)
        headers.set(HEADER, session.routeId)
        routeId = session.routeId
      }
    }
    store.count(decision.action, decision.reason)
    pushRecent({
      at,
      account: accountId,
      provider,
      model,
      session: sessionId ? maskSession(sessionId) : null,
      action: decision.action,
      reason: decision.reason,
      applied: decision.applied,
      // Classify against the id this dispatch settled on. On the create branch
      // `session` is still the pre-creation record (null), so comparing with it
      // reported the id we had just written as foreign on every first turn.
      header: classifyHeader(headerOf(headers, HEADER), sessionId, routeId ?? session?.routeId),
      routeId,
    })
    return routeId
  }

  /** Synchronous header decision for one dispatch. */
  function handleHeaders(request, headers) {
    const provider = typeof request?.provider === 'string' ? request.provider : ''
    const model = typeof request?.model === 'string' ? request.model : ''
    const sessionId = typeof request?.sessionId === 'string' ? request.sessionId : null
    const accountId = activeId
    const sessionKey = sessionId === null ? null : sessionKeyOf(accountId, sessionId)
    const context = sessionKey !== null ? pending.get(sessionKey) : null
    const session = sessionKey !== null ? store.get(sessionKey) : null
    const headerValue = headerOf(headers, HEADER)

    const decision = decide({
      config,
      provider,
      sessionId,
      purpose: request?.purpose,
      headerValue,
      session,
      conflicts: conflictPackages,
      now: now(),
      forced: context?.forced ?? null,
    })
    applyDecision({
      provider,
      model,
      sessionId,
      accountId,
      sessionKey,
      session,
      headers,
      decision,
      fp: context?.fp ?? null,
    })
    if (sessionKey !== null) pending.delete(sessionKey)
    return decision
  }

  /**
   * Wrap one streaming call: account mirroring, prefix check, failover before
   * the first token, and measurement.
   */
  function handleStream(options, next) {
    const provider = typeof options?.provider === 'string' ? options.provider : ''
    const sessionId = typeof options?.sessionId === 'string' ? options.sessionId : null
    const target = config.providers.includes(provider) || provider === config.providerId
    if (!target || options?.purpose !== undefined) return next()

    if (sessionId === null) return next()

    return (async function* run() {
      const tried = new Set()
      let attempts = 0
      let current = null

      const choice = await pickActive()
      current = choice.accountId
      // Routing-only setups (no account pool) keep working: the provider
      // resolves its own credential and the pre-flight gate does not apply.
      if (current === null && config.accounts.length > 0) {
        // Every account is spent, gated or disabled: do not send a request the
        // gateway will reject anyway.
        if (config.fallback.onCapacity && config.fallback.provider) {
          yield* dispatchFallback(options)
          return
        }
        const error = new Error('所有账号的额度都已耗尽，请等待窗口重置或补充账号')
        error.code = 'QUOTA'
        error.status = 402
        throw error
      }
      const sessionKey = sessionKeyOf(current, sessionId)
      const existing = store.get(sessionKey)
      const fp = config.prefixTracking ? fingerprint(options) : null
      const change = fp ? prefixChange(existing?.prefix ?? null, fp) : null
      pending.set(sessionKey, { forced: change?.rotate ? 'prefix-change' : null, fp })

      for (;;) {
        const meter = createMeter(now())
        let sawChunk = false
        try {
          for await (const chunk of next()) {
            if (!sawChunk) sawChunk = true
            meter.observe(chunk, now())
            yield chunk
          }
          recordSample({ sessionKey, accountId: current, provider, model: options.model, sample: meter.result(now()), fp })
          if (current) noteUsed(book, current, now())
          touchAccounts()
          return
        } catch (error) {
          const failure = classifyFailure(error)
          if (!sawChunk) recordFailure(current, failure, options.model)
          pending.delete(sessionKey)
          // A request-level refusal (context overflow, invalid request) is not
          // an account problem: switching accounts would repeat the same error,
          // and DSH 0.3.0 handles context overflow itself (compaction/retry).
          const canRetry = !sawChunk
            && failure.kind !== FAILURE.UNKNOWN
            && failure.kind !== FAILURE.REQUEST
            && attempts + 1 < config.maxStreamAttempts
            && typeof llmStream === 'function'
          if (!canRetry) throw error
          attempts += 1
          if (current) tried.add(current)
          if (failure.kind === FAILURE.QUOTA) void refreshUsage([current].filter(Boolean))
          const nextChoice = await pickActive({ exclude: tried, force: true, reason: 'failover' })
          if (!nextChoice.accountId || nextChoice.accountId === current) {
            if (config.fallback.onCapacity && config.fallback.provider && failure.kind === FAILURE.QUOTA) {
              yield* dispatchFallback(options)
              return
            }
            throw error
          }
          current = nextChoice.accountId
          pushRecent({
            at: now(),
            account: current,
            provider,
            model: options.model,
            session: maskSession(sessionId),
            action: 'failover',
            reason: `${failure.kind} → ${nextChoice.reason}`,
            applied: true,
            header: null,
            routeId: null,
          })
          const retried = llmStream({ ...options })
          for await (const chunk of retried) yield chunk
          return
        }
      }
    })()
  }

  async function* dispatchFallback(options) {
    pushRecent({
      at: now(),
      account: null,
      provider: config.fallback.provider,
      model: config.fallback.model ?? options.model,
      session: typeof options?.sessionId === 'string' ? maskSession(options.sessionId) : null,
      action: 'fallback',
      reason: 'pool-exhausted',
      applied: true,
      header: null,
      routeId: null,
    })
    for await (const chunk of llmStream({
      ...options,
      provider: config.fallback.provider,
      model: config.fallback.model ?? options.model,
    })) {
      yield chunk
    }
  }

  function recordSample({ sessionKey, accountId, provider, model, sample, fp = null }) {
    if (!sample?.measured) return null
    const at = now()
    let session = store.get(sessionKey)
    if (!session) {
      session = {
        routeId: null,
        accountId,
        createdAt: at,
        lastActivityAt: at,
        lastRotateAt: null,
        lastDecisionAt: 0,
        rotations: 0,
        samples: [],
        coldStreak: 0,
        slowStreak: 0,
        lastDecision: null,
        prefix: fp,
        passive: true,
      }
    }
    session.lastActivityAt = at
    if (fp) session.prefix = fp
    if (session.expectPrefill === true) {
      session.expectPrefill = false
    } else {
      const cold = typeof sample.hitPct === 'number' && sample.hitPct < config.warmThresholdPct
      session.coldStreak = cold ? (session.coldStreak ?? 0) + 1 : 0
      const slow = (typeof sample.ttftMs === 'number' && sample.ttftMs > config.slowTtftMs)
        || (typeof sample.throughputTps === 'number' && sample.throughputTps < config.slowTps)
      session.slowStreak = slow ? (session.slowStreak ?? 0) + 1 : 0
    }
    const samples = Array.isArray(session.samples) ? session.samples : []
    const costUsd = estimateCost(priceOf(catalog.models, model), sample)
    samples.push({
      at,
      costUsd,
      hitPct: sample.hitPct,
      ttftMs: sample.ttftMs,
      throughputTps: sample.throughputTps,
      inputTokens: sample.inputTokens,
      cacheReadTokens: sample.cacheReadTokens,
      outputTokens: sample.outputTokens,
      provider,
      model,
      accountId,
    })
    if (samples.length > config.maxSamples) samples.splice(0, samples.length - config.maxSamples)
    session.samples = samples
    store.put(sessionKey, session)
    return session
  }

  /**
   * Declare the llm-pi-ai route in the profile's own patch layer.
   *
   * The settings service only edits rows that live in the profile patch, so a
   * bundle-provided row cannot receive a `models` override. Writing this row
   * once makes the entry configurable; the caller then retries the settings
   * write. The row is replaced in place when it already exists.
   */
  async function ensureProfileRow(models) {
    let profileDir = process.env.DSH_PROFILE_DIR
    if (typeof profileDir !== 'string' || profileDir === '') {
      // The desktop host does not export DSH_PROFILE_DIR to plugins; the
      // settings service knows where the profile patch lives.
      if (typeof resolveProfilePatch === 'function') {
        try {
          const path = await resolveProfilePatch()
          if (typeof path === 'string' && path !== '') profileDir = dirname(path)
        } catch {
          profileDir = ''
        }
      }
    }
    if (typeof profileDir !== 'string' || profileDir === '') {
      throw new Error('cannot locate the profile patch directory')
    }
    const file = join(profileDir, 'cordis.patch.yml')
    let text = ''
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    const block = [
      '- id: llm-pi-ai',
      "  name: '@deepseek-ai/dsh-llm-pi-ai'",
      '  config:',
      '    providers:',
      `      ${config.providerId}:`,
      // The label every model selector shows for this route. Without it the
      // picker falls back to the raw provider id.
      `        displayName: ${PROVIDER_DISPLAY_NAME}`,
      // The reference must be the one this plugin mirrors into, or the route
      // authenticates against a name nothing writes.
      `        apiKeyEnv: ${config.apiKeyRef}`,
      // The gateway speaks the OpenAI wire protocol. Without this, a model the
      // installed pi-ai catalogue does not describe is rejected as needing an api.
      '        api: openai-completions',
      // ...and without a baseURL the same catalogue cannot describe the route.
      `        baseURL: ${config.baseURL}`,
      ...(Array.isArray(models) && models.length > 0
        ? ['        models:', ...models.map((entry) => `          - ${JSON.stringify(entry)}`)]
        : []),
    ]
    const lines = text.split(/\r?\n/)
    const start = lines.findIndex((line) => line.trim() === '- id: llm-pi-ai')
    if (start >= 0) {
      let end = lines.length
      for (let index = start + 1; index < lines.length; index += 1) {
        if (/^- /.test(lines[index]) || /^-$/.test(lines[index])) {
          end = index
          break
        }
      }
      lines.splice(start, end - start, ...block)
    } else {
      if (lines.length > 0 && lines[lines.length - 1].trim() !== '') lines.push('')
      lines.push(...block, '')
    }
    await mkdir(join(profileDir), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await writeFile(tmp, lines.join('\n'), 'utf8')
    await rename(tmp, file)
    return { file, models: Array.isArray(models) ? models.length : 0 }
  }

  /**
   * Keep a subset of catalog models visible in the picker.
   *
   * The selection is stored in this plugin's own config and mirrored into the
   * `llm-pi-ai` provider entry, which is what the model picker reads. An empty
   * selection removes the override, so pi-ai's full catalog returns.
   */
  async function applyModelFilter(selected) {
    if (!Array.isArray(selected)) throw new Error('selected must be an array of model ids')
    const known = new Set(catalog.models.map((model) => model.id))
    const clean = [...new Set(selected.filter((id) => typeof id === 'string' && known.has(id)))]
    // With an empty catalog every id looks unknown, and an empty selection means
    // "drop the override and show the bundled catalogue". A selection made before
    // the catalog arrived must fail instead of silently widening the picker.
    if (selected.length > 0 && clean.length === 0) {
      throw new Error('no selected model id is in the gateway catalog; refresh the catalog, then apply again')
    }
    raw = { ...raw, modelFilter: clean }
    config = normalizeConfig(raw)
    if (typeof persistConfig === 'function') await persistConfig(raw)

    if (typeof mutateSettings !== 'function') {
      return { applied: false, count: clean.length, reason: 'settings service unavailable; selection saved only' }
    }
    const ops = clean.length === 0
      ? [{ op: 'unset', path: ['providers', config.providerId, 'models'] }]
      : [{
        op: 'set',
        path: ['providers', config.providerId, 'models'],
        value: toProviderModels(catalog.models.filter((model) => clean.includes(model.id))),
      }]
    const errors = []
    for (const ns of ['llm-pi-ai', 'include:llm-pi-ai']) {
      try {
        await mutateSettings(ns, ops)
        void refreshDrift()
        return { applied: true, count: clean.length }
      } catch (error) {
        errors.push(`${ns}: ${textOf(error)}`)
      }
    }
    // The row is not writable yet: declare it in the profile layer once.
    const providerModels = toProviderModels(catalog.models.filter((model) => clean.includes(model.id)))
    const written = await ensureProfileRow(clean.length === 0 ? [] : providerModels)
    return {
      applied: false,
      count: clean.length,
      restartRequired: true,
      profilePatch: written.file,
      reason: `${errors.join(' | ')}. Declared the row in the profile patch; restart DSH once, then this switch applies live.`,
    }
  }

  async function refreshReport(range = report.range) {    report.range = ['7d', '30d', '90d'].includes(range) ? range : '7d'
    const rows = []
    const accounts = []
    const errors = []
    for (const account of config.accounts) {
      const key = await keyOf(account.id)
      if (key === null) {
        accounts.push({ id: account.id, error: 'no-key' })
        continue
      }
      const result = await fetchReport({ url: config.reportUrl, range: report.range, key })
      if (result.error) {
        errors.push(`${account.id}: ${result.error}`)
        accounts.push({ id: account.id, error: result.error })
        continue
      }
      rows.push(...result.rows)
      accounts.push({ id: account.id, rows: result.rows.length })
    }
    report.data = aggregateReport(rows)
    report.accounts = accounts
    report.updatedAt = now()
    report.error = errors.length > 0 ? errors.join('; ') : null
    return report
  }

  const OPENAI_FAMILIES = new Set(['', 'deepseek', 'zhipuai', 'moonshotai', 'minimax', 'alibaba',
    'tencent', 'xiaomi', 'stepfun', 'meta', 'openai', 'xai', 'meituan', 'reflection', 'typesafe'])

  function openAiCompatible(model) {
    const family = typeof model?.family === 'string' ? model.family : ''
    return OPENAI_FAMILIES.has(family)
  }

  /**
   * Append newly discovered models to an existing explicit provider list.
   *
   * Only runs when the provider already carries an explicit `models` array:
   * without one, the picker reads pi-ai's bundled catalog (with per-model
   * protocols) and rewriting it from the gateway listing would drop models we
   * cannot express (anthropic / google protocols).
   */
  /**
   * Compare the gateway catalog with the explicit provider list the picker
   * actually serves, so a stale or hand-edited list shows up instead of
   * silently hiding models.
   */
  async function refreshDrift() {
    if (typeof describeSettings !== 'function') return
    try {
      const entries = await describeSettings()
      const entry = (entries ?? []).find((item) => String(item.ns) === 'llm-pi-ai' || String(item.ns) === 'include:llm-pi-ai')
      const providerModels = entry?.value?.providers?.[config.providerId]?.models
      if (!Array.isArray(providerModels)) {
        catalog.drift = { explicit: false, catalog: catalog.models.length, checkedAt: now() }
        return
      }
      const providerIds = new Set(providerModels.map((model) => model?.id).filter(Boolean))
      const catalogIds = new Set(catalog.models.map((model) => model.id))
      // With a visibility filter the picker is *supposed* to hold a subset, so
      // compare against that subset instead of the whole catalog.
      const expected = config.modelFilter.length > 0
        ? catalog.models.filter((model) => config.modelFilter.includes(model.id))
        : catalog.models.filter((model) => openAiCompatible(model))
      const expectedIds = new Set(expected.map((model) => model.id))
      const missing = [...expectedIds].filter((id) => !providerIds.has(id))
      const extra = [...providerIds].filter((id) => !catalogIds.has(id) || (config.modelFilter.length > 0 && !expectedIds.has(id)))
      catalog.drift = {
        explicit: true,
        catalog: catalog.models.length,
        provider: providerIds.size,
        missing,
        extra,
        checkedAt: now(),
      }
    } catch (error) {
      catalog.drift = { error: textOf(error) }
    }
  }

  /**
   * Rewrite the explicit provider list from the live catalog: the visible
   * subset when a filter exists, otherwise the OpenAI-compatible models.
   */
  async function syncProviderModels() {
    const visible = config.modelFilter.length > 0
      ? catalog.models.filter((model) => config.modelFilter.includes(model.id))
      : catalog.models.filter((model) => openAiCompatible(model))
    if (visible.length === 0) throw new Error('nothing to sync: the catalog is empty')
    const value = toProviderModels(visible)
    let lastError = null
    for (const ns of ['llm-pi-ai', 'include:llm-pi-ai']) {
      try {
        await mutateSettings(ns, [{ op: 'set', path: ['providers', config.providerId, 'models'], value }])
        await refreshDrift()
        return { synced: visible.length, drift: catalog.drift ?? null }
      } catch (error) {
        lastError = error
      }
    }
    // No writable row yet: declare it once, then report the restart hint.
    try {
      const written = await ensureProfileRow(value)
      await refreshDrift()
      return { synced: visible.length, drift: catalog.drift ?? null, profilePatch: written.file, restartRequired: true }
    } catch {
      throw lastError
    }
  }

  async function appendNewModelsToProvider() {
    if (typeof describeSettings !== 'function') return
    const entries = await describeSettings()
    const entry = (entries ?? []).find((item) => String(item.ns) === 'llm-pi-ai' || String(item.ns) === 'include:llm-pi-ai')
    const current = entry?.value?.providers?.[config.providerId]?.models
    if (!Array.isArray(current) || current.length === 0) return
    const existing = new Set(current.map((model) => model?.id).filter(Boolean))
    const additions = catalog.models.filter((model) => catalog.newIds.includes(model.id)
      && !existing.has(model.id)
      && openAiCompatible(model))
    if (additions.length === 0) return
    const ids = [...existing, ...additions.map((model) => model.id)]
    const value = toProviderModels(catalog.models.filter((model) => ids.includes(model.id)))
    let lastError = null
    for (const ns of ['llm-pi-ai', 'include:llm-pi-ai']) {
      try {
        await mutateSettings(ns, [{ op: 'set', path: ['providers', config.providerId, 'models'], value }])
        catalog.synced = true
        return
      } catch (error) {
        lastError = error
      }
    }
    throw lastError
  }

  async function refreshCatalog() {    const key = activeId ? await keyOf(activeId) : null
    const result = await fetchCatalog({ baseURL: config.baseURL, key, etag: catalog.etag })
    if (result.notModified) {
      catalog.updatedAt = now()
      return catalog
    }
    if (result.error) {
      catalog.error = result.error
      return catalog
    }
    catalog.models = result.models
    catalog.etag = result.etag
    catalog.updatedAt = now()
    catalog.error = null
    // Remember which ids the picker should know, and surface new arrivals.
    const nextIds = result.models.map((model) => model.id)
    if (Array.isArray(catalog.ids)) {
      const previous = new Set(catalog.ids)
      catalog.newIds = nextIds.filter((id) => !previous.has(id))
      catalog.removedIds = catalog.ids.filter((id) => !nextIds.includes(id))
    } else {
      catalog.newIds = []
      catalog.removedIds = []
    }
    catalog.ids = nextIds
    void refreshDrift()
    if (config.catalogSync && catalog.newIds.length > 0 && typeof mutateSettings === 'function') {
      try {
        await appendNewModelsToProvider()
      } catch (error) {
        catalog.error = `auto-sync failed: ${textOf(error)}`
      }
    }
    // An explicit visibility selection is the user's decision: writing the full
    // catalog over it would silently undo the visibility switch on every
    // refresh, so that write only runs while nothing is selected.
    if (config.catalogSync && config.modelFilter.length === 0 && typeof mutateSettings === 'function') {
      try {
        await mutateSettings('llm-pi-ai', [{
          op: 'set',
          path: ['providers', config.providerId, 'models'],
          value: toProviderModels(result.models),
        }])
        catalog.synced = true
      } catch (error) {
        catalog.synced = false
        warn(`catalog could not be synced into llm-pi-ai: ${textOf(error)}`)
      }
    }
    return catalog
  }

  return {
    handleHeaders,
    handleStream,
    recordSample,
    refreshUsage,
    refreshCatalog,
    refreshReport,
    applyModelFilter,
    syncProviderModels,
    /** Switch the active account explicitly (console / API). */
    async switchAccount(accountId) {
      if (accountId === null || accountId === 'auto') {
        if (accountState?.state) accountState.state.activeId = null
        activeId = null
        mirroredAccount = null
        touchAccounts()
        return { accountId: null, reason: 'auto' }
      }
      if (!config.accounts.some((account) => account.id === accountId)) {
        throw new Error(`unknown account: ${accountId}`)
      }
      const ok = await mirror(accountId)
      if (!ok) throw new Error(`account ${accountId} has no key or the credential store is read-only`)
      if (accountState?.state) accountState.state.activeId = accountId
      touchAccounts()
      return { accountId, reason: 'manual' }
    },
    /**
     * Remove one account immediately: drop it from the saved config, forget its
     * runtime bookkeeping and release the pin when it was the active one. The
     * credential itself stays in the DSH store so re-adding the same keyRef works.
     */
    async removeAccount(accountId) {
      if (typeof accountId !== 'string' || accountId === '') throw new Error('accountId is required')
      if (!config.accounts.some((account) => account.id === accountId)) {
        throw new Error(`unknown account: ${accountId}`)
      }
      const remaining = config.accounts.filter((account) => account.id !== accountId)
      delete book.entries[accountId]
      delete quota[accountId]
      if (activeId === accountId) {
        activeId = null
        mirroredAccount = null
        if (accountState?.state) accountState.state.activeId = null
      }
      await this.applyConfig({ accounts: remaining })
      return {
        removed: accountId,
        remaining: remaining.map((account) => account.id),
      }
    },

    /** Store one account key through the credential service. */
    async setAccountKey(accountId, key) {
      const service = credentialServiceNow()
    if (!service || typeof service.set !== 'function') throw new Error('credential service unavailable')
      const account = config.accounts.find((entry) => entry.id === accountId)
      if (!account) throw new Error(`unknown account: ${accountId}`)
      if (typeof key !== 'string' || key.length < 8) throw new Error('key is too short')
      await service.set(account.keyRef, key)
      mirroredAccount = null
      await refreshUsage([accountId])
      return { accountId, stored: true }
    },
    /** Minimal quota view used to decide the usage polling cadence. */
    setUpdate(next) {
      updateInfo = next
    },
    quotaSnapshot() {
      const snapshot = {}
      for (const [accountId, entry] of Object.entries(quota)) {
        snapshot[accountId] = entry?.usage ?? null
      }
      return snapshot
    },
    getActiveId() {
      return activeId
    },
    /** Run selection once (startup / after a quota read), so the console shows it. */
    async ensureActive() {
      const choice = await pickActive()
      return choice
    },
    /**
     * Apply a configuration patch live: merge, normalize, persist.
     *
     * The plugin owns this write because the settings service only edits rows
     * declared in the profile's own patch, and this row lives in the bundle.
     */
    async applyConfig(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('config patch must be an object')
      const keys = Object.keys(patch)
      if (keys.length === 0) throw new Error('config patch is empty')
      for (const key of keys) {
        if (!CONFIG_KEYS.has(key)) throw new Error(`unknown config key: ${key}`)
      }
      raw = { ...raw, ...patch }
      config = normalizeConfig(raw)
      for (const account of config.accounts) {
        if (!book.entries[account.id]) {
          book.entries[account.id] = {
            exhaustedUntil: null,
            authUntil: null,
            rateUntil: null,
            quarantine: {},
            lastUsedAt: null,
            lastError: null,
          }
        }
      }
      pool = createPool({ maxEntries: config.poolMaxEntries })
      report.range = config.reportRange
      if (typeof persistConfig === 'function') await persistConfig(raw)
      return { fields: keys.length, live: true }
    },
    setConflicts(packages, checkedAt = null) {
      conflictPackages = Array.isArray(packages) ? packages : []
      if (typeof checkedAt === 'number') conflictCheckedAt = checkedAt
    },
    setRoutesProvider(next) {
      getRoutes = typeof next === 'function' ? next : null
      routesCache = { at: 0, value: null }
    },
    setDiagnostics(next) {
      diagnostics = { ...diagnostics, ...next }
    },
    setWiring(patch) {
      Object.assign(wiring, patch)
    },
    getConflicts() {
      return conflictPackages
    },
    getCatalog() {
      return catalog
    },
    status() {
      pruneBook(book, now())
      const state = store.view()
      const accounts = config.accounts.map((account) => ({
        id: account.id,
        label: account.label,
        plan: account.plan,
        enabled: account.enabled !== false,
        keyRefConfigured: quota[account.id]?.error === 'no-key' ? false : undefined,
        ...describeAccount(book, account.id, quota, now()),
        history: (usageHistory[account.id] ?? []).slice(-60),
        projection: projectAll(usageHistory[account.id] ?? [], { now: now() }),
        alert: alertFor(quota[account.id]?.usage ?? null, projectAll(usageHistory[account.id] ?? [], { now: now() })),
      }))
      return buildStatus({
        config,
        state,
        accounts,
        activeId,
        pinnedAccount: accountState?.state?.activeId ?? null,
        catalog,
        report: {
          range: report.range,
          updatedAt: report.updatedAt,
          error: report.error,
          accounts: report.accounts,
          data: report.data,
        },
        cost: summarizeUsage(state.sessions, catalog.models),
        pool: pool.list(),
        conflicts: { checkedAt: conflictCheckedAt, packages: conflictPackages },
        recent,
        lastError: errorMessage,
        startedAt,
        version: PLUGIN_VERSION,
        wiring: { ...wiring },
        diagnostics,
        update: updateInfo,
        routes: routesSnapshot(),
        now,
      })
    },
    note(error) {
      setError(error)
    },
    getError() {
      return errorMessage
    },
    pool,
  }
}

/**
 * Cordis entry.
 *
 * @param {import('cordis').Context} ctx
 * @param {unknown} rawConfig
 */
export function apply(ctx, rawConfig) {
  const base = rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig) ? rawConfig : {}
  const home = dshHome()
  const settingsPath = join(home, 'storages', 'opencode-cache-router', 'settings.json')
  let saved = {}
  try {
    const parsed = JSON.parse(readFileSync(settingsPath, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      try {
        renameSync(settingsPath, `${settingsPath}.corrupt-${Date.now()}`)
      } catch {
        // A damaged override file must never block activation.
      }
    }
  }
  const mergedRaw = { ...base, ...saved }
  const config = normalizeConfig(mergedRaw)
  const persistConfig = async (patch) => {
    await mkdir(dirname(settingsPath), { recursive: true })
    const tmp = `${settingsPath}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(patch, null, 2), 'utf8')
    await rename(tmp, settingsPath)
  }
  const warn = (message) => {
    try {
      ctx.logger?.warn?.(`opencode-cache-router: ${message}`)
    } catch {
      // Logging must never fail a model call.
    }
  }
  const info = (message) => {
    try {
      ctx.logger?.info?.(`opencode-cache-router: ${message}`)
    } catch {
      // Same rule as warn.
    }
  }

  const statePath = config.statePath ?? join(home, 'storages', 'opencode-cache-router', 'state.json')
  const accountPath = config.statePath
    ? `${config.statePath}.accounts.json`
    : join(home, 'storages', 'opencode-cache-router', 'accounts.json')
  const store = createState({ path: statePath, maxSessions: config.maxSessions, warn })
  const accountState = createAccountState({ path: accountPath, accounts: config.accounts, warn })

  const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : null
  /**
   * The credentials service may not be resolvable at activation time; read it
   * again on demand so a hot-reloaded plugin is not stuck with a null service.
   */
  const credentialsNow = () => {
    try {
      return typeof ctx.get === 'function' ? ctx.get('credentials') : null
    } catch {
      return null
    }
  }
  let llmRuntime = null

  // Services may not be resolvable during activation; resolve lazily per write.
  const settingsServiceNow = () => {
    try {
      return typeof ctx.get === 'function' ? ctx.get('settings') : null
    } catch {
      return null
    }
  }

  /**
   * The live provider and model directory, for the settings panel's fallback
   * pickers. Read from the LLM service on demand so a dropdown offers exactly
   * the routes this Harness can dispatch, never a hand-maintained list that
   * drifts from it. Unavailable service or a failed route degrades to an empty
   * list and an `error` string, never to a throw.
   *
   * `listModels(provider)` is async and takes the route it should answer for:
   * called with no argument it resolves provider "undefined", and that
   * rejection is fatal to the whole host. Awaiting it matters for a second
   * reason — a Promise is not an array, so reading it without `await` yields
   * an empty picker and no error at all.
   */
  async function readRoutes() {
    const out = { providers: [], models: [], error: null }
    try {
      const runtime = llmRuntime ?? (typeof ctx.get === 'function' ? ctx.get('llm') : null)
      if (!runtime || typeof runtime.listProviders !== 'function') {
        out.error = 'llm service unavailable'
        return out
      }
      let providers = []
      try {
        providers = (await runtime.listProviders()) ?? []
      } catch (error) {
        out.error = `providers: ${textOf(error)}`
      }
      out.providers = (Array.isArray(providers) ? providers : [])
        .filter((entry) => typeof entry?.id === 'string' && entry.id !== '')
        .map((entry) => ({ id: entry.id, name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id }))
      if (typeof runtime.listModels !== 'function') return out
      for (const provider of out.providers) {
        try {
          const list = (await runtime.listModels(provider.id)) ?? []
          for (const entry of Array.isArray(list) ? list : []) {
            if (typeof entry?.id !== 'string' || entry.id === '') continue
            out.models.push({
              provider: typeof entry.provider === 'string' && entry.provider !== '' ? entry.provider : provider.id,
              id: entry.id,
              name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id,
            })
          }
        } catch (error) {
          // One route that cannot answer must not cost the others their option
          // list, and must never take the status endpoint down with it.
          if (out.error === null) out.error = `models(${provider.id}): ${textOf(error)}`
        }
      }
    } catch (error) {
      out.error = textOf(error)
    }
    return out
  }

  /**
   * `readRoutes` reaches every adapter, so a successful read is cached. Only a
   * read that actually found a route is cached: an empty directory is what the
   * service looks like during activation and right after a reload, and caching
   * that would leave the pickers empty for a whole TTL.
   */
  const ROUTES_TTL_MS = 30_000
  let routesCache = null
  async function describeRoutes() {
    // `now` is a createRouter option, not a helper in this scope: read the clock
    // directly here.
    const at = Date.now()
    if (routesCache !== null && at - routesCache.at < ROUTES_TTL_MS) return routesCache.data
    const data = await readRoutes()
    if (data.error === null && data.providers.length > 0) routesCache = { at, data }
    return data
  }

  const router = createRouter({
    credentials: credentialsNow,
    config,
    rawConfig: mergedRaw,
    store,
    accountState,
    persistConfig,
    llmStream: (options) => llmRuntime.stream(options),
    mutateSettings: (ns, ops) => {
      const service = settingsServiceNow()
      if (!service || typeof service.mutate !== 'function') throw new Error('settings service unavailable')
      return service.mutate(ns, ops)
    },
    resolveProfilePatch: () => {
      const service = settingsServiceNow()
      if (!service || typeof service.prepareDocument !== 'function') return null
      return service.prepareDocument()
    },
    describeSettings: () => {
      const service = settingsServiceNow()
      if (!service || typeof service.describe !== 'function') return null
      return service.describe({ redactSecrets: true })
    },
    warn,
  })

  let timer = null
  let usageTimer = null
  let catalogTimer = null
  let reportTimer = null
  let bootTimers = []
  let disposed = false

  async function scanProfilePatch() {
    let path = null
    try {
      const service = settingsServiceNow()
      if (service && typeof service.prepareDocument === 'function') path = await service.prepareDocument()
    } catch (error) {
      warn(`prepareDocument failed: ${textOf(error)}`)
    }
    if (typeof path !== 'string' || path === '') {
      const dir = process.env.DSH_PROFILE_DIR
      if (typeof dir === 'string' && dir !== '') path = join(dir, 'cordis.patch.yml')
    }
    if (typeof path !== 'string' || path === '') {
      warn('profile patch path unavailable; duplicate-row check skipped')
      return
    }
    try {
      const text = await readFile(path, 'utf8')
      const duplicateRows = (text.match(/^-\s*id:\s*llm-pi-ai\s*$/gm) ?? []).length
      router.setDiagnostics({ duplicateRows, profilePatch: path })
    } catch (error) {
      warn(`profile patch could not be read: ${textOf(error)}`)
    }
  }

  function refreshConflicts() {
    if (disposed) return
    detectConflicts({ profileDir: process.env.DSH_PROFILE_DIR })
      .then((scan) => {
        if (disposed) return
        const previous = router.getConflicts().map((item) => item.name).join(',')
        router.setConflicts(scan.packages, scan.checkedAt)
        const next = scan.packages.map((item) => item.name).join(',')
        if (next !== previous && scan.packages.length > 0) {
          warn(`coexisting OpenCode plugins detected: ${next}; staying in observe-only mode unless allowCoexistence is set`)
        }
      })
      .catch((error) => warn(`competitor scan failed: ${textOf(error)}`))
  }

  try {
    ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
      try {
        const decision = router.handleHeaders(request, headers)
        if (config.debug) info(`${request?.provider}/${request?.model} ${decision.reason}`)
      } catch (error) {
        router.note(error)
      }
      return next()
    }, { prepend: true })
    router.setWiring({ headers: true })
  } catch (error) {
    warn(`request-header hook unavailable: ${textOf(error)}`)
    router.note(error)
  }

  try {
    ctx.inject(['llm'], (scope) => {
      try {
        llmRuntime = scope?.llm ?? ctx.llm
        ctx.on('llm/stream', (options, next) => {
          try {
            return router.handleStream(options, next)
          } catch (error) {
            router.note(error)
            return next()
          }
        }, { prepend: true })
        router.setWiring({ stream: true })
      try {
        router.setRoutesProvider(() => {
          const providers = typeof llmRuntime?.listProviders === 'function' ? (llmRuntime.listProviders() ?? []) : []
          const list = providers
            .filter((provider) => provider && typeof provider.id === 'string')
            .map((provider) => ({
              id: provider.id,
              name: typeof provider.name === 'string' ? provider.name : provider.id,
            }))
          const models = []
          for (const provider of list) {
            try {
              const entries = typeof llmRuntime?.listModels === 'function' ? (llmRuntime.listModels(provider.id) ?? []) : []
              for (const entry of entries) {
                if (entry && typeof entry.id === 'string') {
                  models.push({ provider: provider.id, id: entry.id, name: typeof entry.name === 'string' ? entry.name : entry.id })
                }
              }
            } catch { /* one broken provider must not hide the rest */ }
          }
          return { providers: list, models }
        })
      } catch (error) {
        warn(`route directory unavailable: ${textOf(error)}`)
      }
      } catch (error) {
        warn(`llm/stream hook unavailable: ${textOf(error)}`)
        router.note(error)
      }
    })
  } catch (error) {
    warn(`llm injection failed: ${textOf(error)}`)
    router.note(error)
  }

  try {
    ctx.inject(['webServer'], (scope) => {
      try {
        const webServer = scope?.webServer ?? ctx.webServer
        if (!webServer || typeof webServer.register !== 'function') return
        const effectCtx = typeof scope?.effect === 'function' ? scope : ctx
        const handler = createStatusHandler({
          // `routes` rides beside the status document rather than inside it:
          // it is a live service lookup for the panels' pickers, not a fact
          // about this plugin that the status contract should carry. It is also
          // the only part that leaves this module, so it must never be able to
          // fail the whole payload.
          getPayload: async () => {
            const status = router.status()
            try {
              return { ...status, routes: await describeRoutes() }
            } catch {
              return status
            }
          },
          warn,
          actions: async (body) => {
            const action = typeof body?.action === 'string' ? body.action : ''
            if (action === 'switch') return router.switchAccount(body.accountId ?? null)
            if (action === 'remove-account') return router.removeAccount(body.accountId)
            if (action === 'sync-models') return router.syncProviderModels()
            if (action === 'set-key') return router.setAccountKey(body.accountId, body.key)
            if (action === 'refresh-usage') {
              await router.refreshUsage(null)
              await router.ensureActive()
              return { refreshed: true, activeAccount: router.getActiveId() }
            }
            if (action === 'refresh-catalog') {
              const result = await router.refreshCatalog()
              return { models: result.models.length, synced: result.synced }
            }
            if (action === 'report') {
              const result = await router.refreshReport(body.range ?? null)
              return { range: result.range, requests: result.data?.requests ?? 0 }
            }
            if (action === 'config') return router.applyConfig(body.patch)
            if (action === 'models') return router.applyModelFilter(body.selected)
            if (action === 'describe') {
              const service = settingsServiceNow()
              if (!service || typeof service.describe !== 'function') throw new Error('settings service unavailable')
              const list = service.describe({ redactSecrets: true }) ?? []
              return {
                entries: list.map((entry) => ({
                  ns: entry.ns,
                  autoGenerate: entry.autoGenerate,
                  revision: entry.revision,
                  keys: entry.value && typeof entry.value === 'object' ? Object.keys(entry.value) : [],
                })),
              }
            }
            if (action === 'credentials-check') {
              const service = credentialsNow()
              const out = {
                serviceAtLoad: credentials === null ? 'null' : typeof credentials === 'function' ? 'lazy' : typeof credentials.resolve,
                serviceNow: service === null ? 'null' : typeof service.resolve,
                accounts: [],
              }
              if (service && typeof service.resolve === 'function') {
                for (const account of config.accounts) {
                  try {
                    const hit = await service.resolve(account.keyRef)
                    out.accounts.push({
                      id: account.id,
                      ref: account.keyRef,
                      resolved: typeof hit?.value === 'string' && hit.value !== '',
                      valueLength: typeof hit?.value === 'string' ? hit.value.length : 0,
                      source: hit?.source ?? null,
                    })
                  } catch (error) {
                    out.accounts.push({ id: account.id, ref: account.keyRef, error: String(error?.message ?? error) })
                  }
                }
              }
              return out
            }
            if (action === 'probe') {
              await router.refreshUsage([body.accountId])
              return { probed: body.accountId }
            }
            throw new Error(`unknown action: ${action}`)
          },
        })
        // DSH 0.3.0 gives every web route an authentication policy and defaults
        // it to `required`; a route registered without one answers 401 to the
        // local desktop shell. `statusRouteAuth` admits loopback anonymously as
        // before 0.3.0 and keeps remote callers authenticated.
        effectCtx.effect(
          () => webServer.register({ kind: 'exact', path: STATUS_PATH, handler, auth: statusRouteAuth }),
          'opencode-cache-router: status route',
        )
        router.setWiring({ web: true })
      } catch (error) {
        warn(`status route registration failed: ${textOf(error)}`)
        router.note(error)
      }
    })
  } catch (error) {
    warn(`webServer injection failed: ${textOf(error)}`)
    router.note(error)
  }

  try {
    ctx.effect(() => {
      refreshConflicts()
      const UPDATE_REPO = 'seventqiyan/dsh-opencode-cache-router'
      let updateTimer = null
      const checkForUpdate = async () => {
        if (config.updateCheck === false) return
        try {
          const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-opencode-cache-router' },
            signal: AbortSignal.timeout(15_000),
          })
          if (!response.ok) return
          const release = await response.json()
          const latest = String(release?.tag_name ?? '').replace(/^v/i, '')
          if (latest === '') return
          router.setUpdate({
            checkedAt: now(),
            latest,
            url: typeof release.html_url === 'string' ? release.html_url : null,
            available: isNewer(PLUGIN_VERSION, latest),
            command: installCommand(UPDATE_REPO, latest, 'dsh-opencode-cache-router'),
          })
        } catch {
          // Offline / rate limited: stay silent, the panel must not warn about it.
        }
      }
      const boot = () => {
        void checkForUpdate()
        updateTimer = setInterval(() => void checkForUpdate(), 24 * 3_600_000)
        updateTimer.unref?.()
        void scanProfilePatch()
        void (async () => {
          await router.refreshUsage(null)
          await router.ensureActive()
          await router.refreshCatalog()
          await router.refreshReport()
        })()
      }
      boot()
      // DSH services (credentials, network) settle a moment after activation;
      // two cheap retries keep the console from opening on an empty snapshot.
      bootTimers = [setTimeout(boot, 2000), setTimeout(boot, 10000)]
      for (const id of bootTimers) id.unref?.()
      timer = setInterval(refreshConflicts, config.competitorCheckMs)
      const baseUsageInterval = config.usageRefreshMs
    const scheduleUsage = () => {
      let delay = config.usageRefreshMs
      try {
        const usage = router.quotaSnapshot()
        const nearLimit = Object.values(usage).some((windows) => ['rolling', 'weekly', 'monthly']
          .some((key) => typeof windows?.[key]?.pct === 'number' && windows[key].pct >= 90))
        if (nearLimit) delay = Math.min(delay, 120_000)
      } catch {
        // A broken snapshot must not stop the refresh loop.
      }
      usageTimer = setTimeout(async () => {
        try {
          await router.refreshUsage(null)
        } finally {
          scheduleUsage()
        }
      }, delay)
      usageTimer.unref?.()
    }
    scheduleUsage()
    void baseUsageInterval
      catalogTimer = setInterval(() => void router.refreshCatalog(), config.catalogRefreshMs)
      reportTimer = setInterval(() => void router.refreshReport(), config.reportRefreshMs)
      timer.unref?.()
      usageTimer.unref?.()
      catalogTimer.unref?.()
      reportTimer.unref?.()
      info(`active: provider=${config.providerId} accounts=${config.accounts.length} mode=${config.mode}`)
      return async () => {
        disposed = true
        for (const id of [timer, usageTimer, catalogTimer, reportTimer, updateTimer]) {
        if (id === null) continue
        clearInterval(id)
        clearTimeout(id)
      }
        for (const id of bootTimers) clearTimeout(id)
        timer = null
        usageTimer = null
        catalogTimer = null
        reportTimer = null
        bootTimers = []
        await store.dispose()
        await accountState.dispose()
      }
    }, 'opencode-cache-router: lifecycle')
  } catch (error) {
    warn(`lifecycle registration failed: ${textOf(error)}`)
    refreshConflicts()
    void router.refreshUsage(null)
  }
}



