/**
 * Configuration for the combined OpenCode Go router.
 *
 * Accounts, quota gates, cache routing and the console all read one normalized
 * object so an omitted or malformed key can never fail activation.
 *
 * @module dsh-opencode-cache-router/config
 */

export const DEFAULTS = Object.freeze({
  // ── Provider / accounts ────────────────────────────────────────────────
  providerId: 'opencode-go',
  baseURL: 'https://opencode.ai/inference/go/v1',
  apiKeyRef: 'OPENCODE_API_KEY',
  accounts: Object.freeze([]),
  activeAccount: 'auto',
  autoSwitch: true,
  updateCheck: true,
  preferPrimary: false,
  primaryAccount: '',
  // ── Quota ──────────────────────────────────────────────────────────────
  usageRefreshMs: 600000,
  usageStaleMs: 3600000,
  exhaustedPct: 100,
  // 100 means "switch only when the account is actually spent"; lower values
  // move traffic early to a more idle account.
  softLimitPct: 100,
  authCooldownMs: 1800000,
  modelQuarantineMs: 1800000,
  rateLimitCooldownMs: 60000,
  maxStreamAttempts: 3,
  // ── Failover ───────────────────────────────────────────────────────────
  fallback: Object.freeze({ provider: null, model: null, onCapacity: false }),
  // ── Speed gate ─────────────────────────────────────────────────────────
  speedGate: true,
  slowTtftMs: 15000,
  slowTps: 30,
  slowStreak: 2,
  // ── Cache routing ──────────────────────────────────────────────────────
  providers: Object.freeze(['opencode-go']),
  mode: 'enabled',
  warmThresholdPct: 30,
  minRotationGapMs: 60000,
  cacheTtlMs: 3600000,
  maxSamples: 20,
  decisionDedupeMs: 1000,
  maxSessions: 200,
  statePath: null,
  foreignHeader: 'respect',
  allowCoexistence: false,
  consoleRefreshMs: 5000,
  competitorCheckMs: 30000,
  // ── Prefix fingerprint (fold / system rewrite) ─────────────────────────
  prefixTracking: true,
  // ── Warm route pool ────────────────────────────────────────────────────
  poolEnabled: true,
  poolMinHitPct: 60,
  poolTtlMs: 3600000,
  poolMaxEntries: 20,
  // ── Official usage export ──────────────────────────────────────────────
  reportUrl: 'https://opencode.ai/console/api/v2/usage/export',
  reportRange: '7d',
  reportRefreshMs: 600000,
  // ── Catalog ────────────────────────────────────────────────────────────
  // pi-ai ships the OpenCode Go catalog, so the gateway listing is read for
  // prices/limits in the console, and syncing it back into llm-pi-ai is off by
  // default (it would overwrite the catalog pi-ai already knows).
  // New gateway models are appended to the provider once discovered; the
  // picker then shows them without a plugin update.
  catalogSync: true,
  catalogRefreshMs: 3600000,
  // Model ids kept visible in the picker; empty means the full catalog.
  modelFilter: Object.freeze([]),
  debug: false,
})

const MODES = new Set(['enabled', 'observe', 'dryRun'])
const FOREIGN = new Set(['respect', 'override'])

function clampInt(value, fallback, min, max) {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function clampPct(value, fallback, min = 0, max = 100) {
  return clampInt(value, fallback, min, max)
}

function stringList(value, fallback) {
  if (!Array.isArray(value)) return [...fallback]
  const out = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed !== '' && !out.includes(trimmed)) out.push(trimmed)
  }
  return out.length > 0 ? out : [...fallback]
}

function normalizeAccount(raw, index, fallbackKeyRef) {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id.trim() : `account-${index + 1}`
  const label = typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label.trim() : id
  const keyRef = typeof raw.keyRef === 'string' && raw.keyRef.trim() !== ''
    ? raw.keyRef.trim()
    : `${fallbackKeyRef}_${index + 1}`
  const plan = typeof raw.plan === 'string' && raw.plan.trim() !== '' ? raw.plan.trim() : 'go'
  const enabled = raw.enabled !== false
  return Object.freeze({ id, label, keyRef, plan, enabled })
}

function normalizeAccounts(raw, apiKeyRef) {
  const list = Array.isArray(raw) ? raw : []
  const seen = new Set()
  const out = []
  for (const [index, item] of list.entries()) {
    const account = normalizeAccount(item, index, apiKeyRef)
    if (!account || seen.has(account.id)) continue
    seen.add(account.id)
    out.push(account)
  }
  return Object.freeze(out)
}

function normalizeFallback(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULTS.fallback
  return Object.freeze({
    provider: typeof raw.provider === 'string' && raw.provider !== '' ? raw.provider : null,
    model: typeof raw.model === 'string' && raw.model !== '' ? raw.model : null,
    onCapacity: raw.onCapacity === true,
  })
}

/**
 * @param {unknown} input - raw row config.
 * @returns {typeof DEFAULTS} frozen, fully populated config.
 */
export function normalizeConfig(input) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const apiKeyRef = typeof raw.apiKeyRef === 'string' && raw.apiKeyRef.trim() !== ''
    ? raw.apiKeyRef.trim()
    : DEFAULTS.apiKeyRef
  const config = {
    providerId: typeof raw.providerId === 'string' && raw.providerId.trim() !== ''
      ? raw.providerId.trim()
      : DEFAULTS.providerId,
    baseURL: typeof raw.baseURL === 'string' && raw.baseURL.trim() !== ''
      ? raw.baseURL.trim().replace(/\/+$/, '')
      : DEFAULTS.baseURL,
    apiKeyRef,
    accounts: normalizeAccounts(raw.accounts, apiKeyRef),
    activeAccount: typeof raw.activeAccount === 'string' && raw.activeAccount.trim() !== ''
      ? raw.activeAccount.trim()
      : DEFAULTS.activeAccount,
    autoSwitch: raw.autoSwitch !== false,
    updateCheck: raw.updateCheck !== false,
    preferPrimary: raw.preferPrimary === true,
    primaryAccount: typeof raw.primaryAccount === 'string' ? raw.primaryAccount.trim() : '',
    usageRefreshMs: clampInt(raw.usageRefreshMs, DEFAULTS.usageRefreshMs, 30000, 86_400_000),
    usageStaleMs: clampInt(raw.usageStaleMs, DEFAULTS.usageStaleMs, 60000, 7 * 86_400_000),
    exhaustedPct: clampPct(raw.exhaustedPct, DEFAULTS.exhaustedPct, 1, 100),
    softLimitPct: clampPct(raw.softLimitPct, DEFAULTS.softLimitPct, 1, 100),
    authCooldownMs: clampInt(raw.authCooldownMs, DEFAULTS.authCooldownMs, 0, 86_400_000),
    modelQuarantineMs: clampInt(raw.modelQuarantineMs, DEFAULTS.modelQuarantineMs, 0, 86_400_000),
    rateLimitCooldownMs: clampInt(raw.rateLimitCooldownMs, DEFAULTS.rateLimitCooldownMs, 0, 86_400_000),
    maxStreamAttempts: clampInt(raw.maxStreamAttempts, DEFAULTS.maxStreamAttempts, 1, 6),
    fallback: normalizeFallback(raw.fallback),
    speedGate: raw.speedGate !== false,
    slowTtftMs: clampInt(raw.slowTtftMs, DEFAULTS.slowTtftMs, 1000, 600_000),
    slowTps: clampInt(raw.slowTps, DEFAULTS.slowTps, 1, 10_000),
    slowStreak: clampInt(raw.slowStreak, DEFAULTS.slowStreak, 1, 10),
    providers: Object.freeze(stringList(raw.providers, DEFAULTS.providers)),
    mode: MODES.has(raw.mode) ? raw.mode : DEFAULTS.mode,
    warmThresholdPct: clampPct(raw.warmThresholdPct, DEFAULTS.warmThresholdPct),
    minRotationGapMs: clampInt(raw.minRotationGapMs, DEFAULTS.minRotationGapMs, 0, 86_400_000),
    cacheTtlMs: clampInt(raw.cacheTtlMs, DEFAULTS.cacheTtlMs, 0, 7 * 86_400_000),
    maxSamples: clampInt(raw.maxSamples, DEFAULTS.maxSamples, 1, 100),
    decisionDedupeMs: clampInt(raw.decisionDedupeMs, DEFAULTS.decisionDedupeMs, 0, 60_000),
    maxSessions: clampInt(raw.maxSessions, DEFAULTS.maxSessions, 1, 2000),
    statePath: typeof raw.statePath === 'string' && raw.statePath.trim() !== '' ? raw.statePath.trim() : null,
    foreignHeader: FOREIGN.has(raw.foreignHeader) ? raw.foreignHeader : DEFAULTS.foreignHeader,
    allowCoexistence: raw.allowCoexistence === true,
    consoleRefreshMs: clampInt(raw.consoleRefreshMs, DEFAULTS.consoleRefreshMs, 1000, 120_000),
    competitorCheckMs: clampInt(raw.competitorCheckMs, DEFAULTS.competitorCheckMs, 5000, 600_000),
    prefixTracking: raw.prefixTracking !== false,
    poolEnabled: raw.poolEnabled !== false,
    poolMinHitPct: clampPct(raw.poolMinHitPct, DEFAULTS.poolMinHitPct),
    poolTtlMs: clampInt(raw.poolTtlMs, DEFAULTS.poolTtlMs, 60_000, 7 * 86_400_000),
    poolMaxEntries: clampInt(raw.poolMaxEntries, DEFAULTS.poolMaxEntries, 1, 200),
    modelFilter: Object.freeze(stringList(raw.modelFilter, [])),
    catalogSync: raw.catalogSync !== false,    catalogRefreshMs: clampInt(raw.catalogRefreshMs, DEFAULTS.catalogRefreshMs, 60_000, 7 * 86_400_000),
    reportUrl: typeof raw.reportUrl === 'string' && raw.reportUrl.trim() !== ''
      ? raw.reportUrl.trim()
      : DEFAULTS.reportUrl,
    reportRange: ['7d', '30d', '90d'].includes(raw.reportRange) ? raw.reportRange : DEFAULTS.reportRange,
    reportRefreshMs: clampInt(raw.reportRefreshMs, DEFAULTS.reportRefreshMs, 60_000, 86_400_000),
    debug: raw.debug === true,
  }
  return Object.freeze(config)
}

/** Provider routes the plugin owns. */
export function providerIds(config) {
  return [...config.providers]
}
