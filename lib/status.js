/**
 * Status document for the console and the `/opencode-cache-router/status`
 * endpoint.
 *
 * Derived from counters, routing ids, quota percentages and measured tokens
 * only: no API key, no prompt, no message content, no model output. Session ids
 * are masked, account keys never leave the Host.
 *
 * @module dsh-opencode-cache-router/status
 */

const SESSION_LIMIT = 50
const SAMPLE_LIMIT = 10

/**
 * @param {string} sessionId - raw Session id.
 * @returns {string} masked id that still identifies the Session.
 */
export function maskSession(sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return ''
  if (sessionId.length <= 20) return sessionId
  return `${sessionId.slice(0, 12)}…${sessionId.slice(-4)}`
}

function splitKey(key) {
  const index = typeof key === 'string' ? key.indexOf('::') : -1
  if (index < 0) return { account: null, sessionId: key }
  return { account: key.slice(0, index), sessionId: key.slice(index + 2) }
}

/**
 * @param {object} input
 * @param {object} input.config - effective config.
 * @param {{sessions: Record<string, object>, stats: object}} input.state - session store view.
 * @param {readonly object[]} input.accounts - described accounts.
 * @param {string | null} input.activeId - pinned account id, if any.
 * @param {object} input.catalog - {models, updatedAt, error, etag}
 * @param {object} input.cost - summarizeUsage result.
 * @param {readonly object[]} input.pool - warm routing ids.
 * @param {{checkedAt: number, packages: readonly object[]}} input.conflicts
 * @param {readonly object[]} input.recent - newest-first decisions.
 * @param {string | null} input.lastError
 * @param {number} input.startedAt
 * @param {string} input.version
 * @param {{headers: boolean, stream: boolean, web: boolean}} [input.wiring]
 * @param {() => number} [input.now]
 * @returns {object} JSON-serializable status document.
 */
export function buildStatus({
  config, state, accounts = [], activeId = null, catalog = null, cost = null, pool = [], diagnostics = null,
  report = null, pinnedAccount = null, routes = null, update = null, conflicts, recent, lastError, startedAt, version, wiring, now = () => Date.now(),
}) {
  const sessions = Object.entries(state.sessions)
    .map(([key, record]) => {
      const { account, sessionId } = splitKey(key)
      const samples = (record.samples ?? []).slice(-SAMPLE_LIMIT)
      return {
        account,
        id: maskSession(sessionId),
        routeId: typeof record.routeId === 'string' ? record.routeId : null,
        rotations: record.rotations ?? 0,
        lastRotateAt: record.lastRotateAt ?? null,
        lastHitPct: Array.isArray(record.samples) && record.samples.length > 0
          ? record.samples[record.samples.length - 1].hitPct ?? null
          : null,
        lastDecision: record.lastDecision ?? null,
        lastActivityAt: record.lastActivityAt ?? null,
        samples: samples.map((sample) => ({
          at: sample.at,
          model: sample.model ?? null,
          hitPct: sample.hitPct ?? null,
          ttftMs: sample.ttftMs ?? null,
          throughputTps: sample.throughputTps ?? null,
          inputTokens: sample.inputTokens ?? 0,
          cacheReadTokens: sample.cacheReadTokens ?? 0,
          outputTokens: sample.outputTokens ?? 0,
          costUsd: typeof sample.costUsd === 'number' ? sample.costUsd : null,
        })),
      }
    })
    .sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))
    .slice(0, SESSION_LIMIT)

  return {
    ok: true,
    plugin: { name: 'dsh-opencode-cache-router', version },
    startedAt,
    uptimeMs: Math.max(0, now() - startedAt),
    mode: config.mode,
    effectiveMode: config.mode === 'enabled' && conflicts.packages.length > 0 && !config.allowCoexistence
      ? 'observe'
      : config.mode,
    upstream: {
      provider: config.providerId,
      baseURL: config.baseURL,
      fallback: config.fallback,
    },
    wiring: wiring ?? { headers: true, stream: true, web: true },
    diagnostics: diagnostics ?? null,
    update: update ?? null,
    routes: routes ?? { providers: [], models: [] },
    config: {
      providerId: config.providerId,
      baseURL: config.baseURL,
      providers: [...config.providers],
      accounts: config.accounts.map((account) => ({
        id: account.id,
        label: account.label,
        plan: account.plan,
        keyRef: account.keyRef,
        enabled: account.enabled !== false,
      })),
      warmThresholdPct: config.warmThresholdPct,
      minRotationGapMs: config.minRotationGapMs,
      cacheTtlMs: config.cacheTtlMs,
      maxSamples: config.maxSamples,
      foreignHeader: config.foreignHeader,
      allowCoexistence: config.allowCoexistence,
      statePath: config.statePath,
      speedGate: config.speedGate,
      slowTtftMs: config.slowTtftMs,
      slowTps: config.slowTps,
      slowStreak: config.slowStreak,
      exhaustedPct: config.exhaustedPct,
      softLimitPct: config.softLimitPct,
      usageRefreshMs: config.usageRefreshMs,
      usageStaleMs: config.usageStaleMs,
      authCooldownMs: config.authCooldownMs,
      modelQuarantineMs: config.modelQuarantineMs,
      rateLimitCooldownMs: config.rateLimitCooldownMs,
      maxStreamAttempts: config.maxStreamAttempts,
      prefixTracking: config.prefixTracking,
      poolEnabled: config.poolEnabled,
      poolMinHitPct: config.poolMinHitPct,
      poolTtlMs: config.poolTtlMs,
      poolMaxEntries: config.poolMaxEntries,
      catalogSync: config.catalogSync,
      modelFilter: [...config.modelFilter],
      catalogRefreshMs: config.catalogRefreshMs,
      consoleRefreshMs: config.consoleRefreshMs,
      competitorCheckMs: config.competitorCheckMs,
      reportUrl: config.reportUrl,
      reportRefreshMs: config.reportRefreshMs,
      reportRange: config.reportRange,
    },
    activeAccount: activeId,
    pinnedAccount: pinnedAccount ?? null,
    autoSwitch: config.autoSwitch !== false,
    preferPrimary: config.preferPrimary !== false,
    primaryAccount: config.primaryAccount || null,
    accounts,
    stats: {
      requests: state.stats.requests ?? 0,
      rotations: state.stats.rotations ?? 0,
      keeps: state.stats.keeps ?? 0,
      creates: state.stats.creates ?? 0,
      passes: state.stats.passes ?? 0,
      byReason: { ...(state.stats.byReason ?? {}) },
    },
    catalog: catalog
      ? {
        count: catalog.models?.length ?? 0,
        updatedAt: catalog.updatedAt ?? null,
        error: catalog.error ?? null,
        synced: catalog.synced === true,
        newIds: Array.isArray(catalog.newIds) ? catalog.newIds : [],
        removedIds: Array.isArray(catalog.removedIds) ? catalog.removedIds : [],
        drift: catalog.drift ?? null,
        models: (catalog.models ?? []).slice(0, 60).map((model) => ({
          id: model.id,
          name: model.name,
          contextWindow: model.contextWindow,
          maxOutput: model.maxOutput,
          input: model.input,
          efforts: model.efforts,
          cost: model.cost,
        })),
      }
      : null,
    cost,
    report: report === null ? null : {
      range: report.range ?? null,
      updatedAt: report.updatedAt ?? null,
      error: report.error ?? null,
      accounts: report.accounts ?? [],
      data: report.data ?? null,
    },
    pool: pool.map((entry) => ({ ...entry, routeId: entry.routeId })),
    conflicts: { checkedAt: conflicts.checkedAt ?? null, packages: conflicts.packages ?? [] },
    sessions,
    recent: recent.slice(0, 100),
    lastError: typeof lastError === 'string' ? lastError.slice(0, 300) : null,
  }
}
