import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createRouter, HEADER } from '../index.js'
import { clearExhausted, createBook, blockedReason, noteAuthFailure, noteExhausted, noteRateLimit, noteUsed, pruneBook, quarantineModel, selectAccount } from '../lib/accounts.js'
import { fetchCatalog, normalizeModel, reasoningEffortsOf, toProviderModels, usableModels } from '../lib/catalog.js'
import { estimateCost, priceOf, summarizeUsage } from '../lib/cost.js'
import { normalizeConfig } from '../lib/config.js'
import { classifyFailure, FAILURE, switchable } from '../lib/failover.js'
import { createStatusHandler } from '../lib/http.js'
import { createPool } from '../lib/pool.js'
import { fingerprint, prefixChange } from '../lib/prefix.js'
import { createState } from '../lib/state.js'
import { fetchUsage, isExhausted, maxUsedPct, parseUsage, resetAt } from '../lib/usage.js'

const NOW = 1_800_000_000_000
const ACCOUNTS = [{ id: 'main', label: '主账号', keyRef: 'K1', plan: 'go' }, { id: 'backup', label: '备用账号', keyRef: 'K2', plan: 'go' }]

const realUsage = {
  usage: {
    rolling: { status: 'ok', percent: 0, resetsAt: '2026-11-29T16:15:12.000Z' },
    weekly: { status: 'ok', percent: 37, resetsAt: '2026-11-30T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 52, resetsAt: '2026-12-13T03:03:30.000Z' },
  },
}

test('parseUsage reads the three live windows and the worst one', () => {
  const usage = parseUsage(realUsage)
  assert.equal(usage.weekly.pct, 37)
  assert.equal(usage.monthly.pct, 52)
  assert.equal(maxUsedPct(usage), 52)
  assert.equal(parseUsage({}), null)
})

test('exhaustion is a 100% window or an error status', () => {
  assert.equal(isExhausted(parseUsage(realUsage)), false)
  assert.equal(isExhausted(parseUsage({ usage: { monthly: { percent: 100 } } })), true)
  assert.equal(isExhausted(parseUsage({ usage: { weekly: { percent: 3, status: 'limit_reached' } } })), true)
})

test('resetAt takes the earliest reset the gateway reported', () => {
  assert.equal(resetAt(parseUsage(realUsage)), Date.parse('2026-11-29T16:15:12.000Z'))
})

test('fetchUsage turns a network failure into data, never an exception', async () => {
  const result = await fetchUsage({
    baseURL: 'http://127.0.0.1:1',
    key: 'k',
    now: () => NOW,
    fetchImpl: async () => {
      throw new Error('boom')
    },
  })
  assert.equal(result.error, 'boom')
  assert.equal(result.at, NOW)
})

test('selection prefers the pinned account when it is usable', () => {
  const book = createBook(ACCOUNTS)
  const choice = selectAccount({ book, accounts: ACCOUNTS, quota: {}, model: 'm', pin: 'backup', now: NOW })
  assert.equal(choice.accountId, 'backup')
  assert.equal(choice.reason, 'pinned')
})

test('selection skips auth-blocked and exhausted accounts', () => {
  const book = createBook(ACCOUNTS)
  noteAuthFailure(book, 'main', { now: NOW, cooldownMs: 10_000 })
  const first = selectAccount({ book, accounts: ACCOUNTS, quota: {}, model: 'm', pin: 'auto', now: NOW })
  assert.equal(first.accountId, 'backup')
  noteExhausted(book, 'backup', { now: NOW, until: null, fallbackMs: 10_000 })
  assert.equal(selectAccount({ book, accounts: ACCOUNTS, quota: {}, model: 'm', pin: 'auto', now: NOW }), null)
})

test('selection prefers cache affinity over quota pressure', () => {
  const book = createBook(ACCOUNTS)
  const quota = { main: { usage: parseUsage({ usage: { monthly: { percent: 80 } } }) }, backup: { usage: parseUsage({ usage: { monthly: { percent: 1 } } }) } }
  const choice = selectAccount({ book, accounts: ACCOUNTS, quota, warmHits: { main: 72 }, model: 'm', pin: 'auto', now: NOW })
  assert.equal(choice.accountId, 'main')
  assert.equal(choice.reason, 'cache-affinity')
})

test('selection spreads to the least-pressured account and then the faster one', () => {
  const book = createBook(ACCOUNTS)
  const quota = { main: { usage: parseUsage({ usage: { monthly: { percent: 60 } } }) }, backup: { usage: parseUsage({ usage: { monthly: { percent: 5 } } }) } }
  const least = selectAccount({ book, accounts: ACCOUNTS, quota, model: 'm', pin: 'auto', now: NOW })
  assert.equal(least.accountId, 'backup')

  const equal = { main: { usage: parseUsage({ usage: { monthly: { percent: 5 } } }) }, backup: { usage: parseUsage({ usage: { monthly: { percent: 5 } } }) } }
  const fastest = selectAccount({ book, accounts: ACCOUNTS, quota: equal, speeds: { main: { tps: 20 }, backup: { tps: 90 } }, model: 'm', pin: 'auto', now: NOW })
  assert.equal(fastest.accountId, 'backup')
  assert.equal(fastest.reason, 'fastest-account')
})

test('a quarantined model blocks only that model on that account', () => {
  const book = createBook(ACCOUNTS)
  quarantineModel(book, 'main', 'deepseek-v4-pro', { now: NOW, ms: 60_000 })
  assert.equal(blockedReason(book, 'main', 'deepseek-v4-pro', NOW)?.kind, 'model-quarantine')
  assert.equal(blockedReason(book, 'main', 'deepseek-v4.1-flash', NOW), null)
})

test('pruneBook clears expired gates', () => {
  const book = createBook(ACCOUNTS)
  noteUsed(book, 'main', NOW)
  noteAuthFailure(book, 'main', { now: NOW, cooldownMs: 1000 })
  pruneBook(book, NOW + 5000)
  assert.equal(blockedReason(book, 'main', 'm', NOW + 5000), null)
})

test('failure classification maps codes, statuses and messages', () => {
  assert.equal(classifyFailure({ code: 'QUOTA' }).kind, FAILURE.QUOTA)
  assert.equal(classifyFailure({ status: 401 }).kind, FAILURE.AUTH)
  assert.equal(classifyFailure({ status: 429, message: 'monthly quota exhausted' }).kind, FAILURE.QUOTA)
  assert.equal(classifyFailure({ status: 429, message: 'slow down' }).kind, FAILURE.RATE_LIMIT)
  assert.equal(classifyFailure({ status: 503 }).kind, FAILURE.SERVER)
  assert.equal(classifyFailure({ code: 'TRANSPORT' }).kind, FAILURE.TRANSPORT)
  assert.equal(classifyFailure(new Error('weird')).kind, FAILURE.UNKNOWN)
  assert.equal(switchable(FAILURE.QUOTA), true)
  assert.equal(switchable(FAILURE.SERVER), false)
})

test('request-level failures are neither account nor model faults', () => {
  // DSH 0.3.0 reports an oversized prompt as CONTEXT_WINDOW_EXCEEDED (HTTP 413).
  const overflow = classifyFailure({ code: 'CONTEXT_WINDOW_EXCEEDED', status: 413, message: 'context length exceeded' })
  assert.equal(overflow.kind, FAILURE.REQUEST)
  assert.equal(overflow.retryable, false)
  assert.equal(switchable(FAILURE.REQUEST), false)
  assert.equal(classifyFailure({ status: 413 }).kind, FAILURE.REQUEST)
  assert.equal(classifyFailure({ status: 400, message: 'invalid request' }).kind, FAILURE.REQUEST)
  assert.equal(classifyFailure({ status: 422, message: 'unprocessable' }).kind, FAILURE.REQUEST)
  assert.equal(classifyFailure(new Error('context length exceeded')).kind, FAILURE.REQUEST)
  // A 400 naming an invalid key is still an auth failure.
  assert.equal(classifyFailure({ status: 400, message: 'invalid api key' }).kind, FAILURE.AUTH)
})

test('prefixChange detects rewrites, compaction and plain growth', () => {
  const base = fingerprint({ system: 'sys', messages: [{ role: 'user', content: 'hi' }] })
  assert.equal(prefixChange(null, base), null)
  const grown = fingerprint({ system: 'sys', messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'ok' }] })
  assert.deepEqual(prefixChange(base, grown), { kind: 'extended', rotate: false })
  const rewritten = fingerprint({ system: 'sys2', messages: [{ role: 'user', content: 'hi' }] })
  assert.deepEqual(prefixChange(base, rewritten), { kind: 'system-rewrite', rotate: true })
  const compacted = fingerprint({ system: 'sys', messages: [] })
  assert.equal(prefixChange(grown, compacted).kind, 'compacted')
})

test('the pool adopts only warm, fresh entries of the same account', () => {
  const pool = createPool({ maxEntries: 4 })
  pool.park({ accountId: 'main', routeId: 'ses_warm', hitPct: 88, at: NOW - 1000 })
  pool.park({ accountId: 'main', routeId: 'ses_cold', hitPct: 5, at: NOW - 1000 })
  pool.park({ accountId: 'backup', routeId: 'ses_other', hitPct: 90, at: NOW - 1000 })
  assert.equal(pool.adopt({ accountId: 'main', now: NOW, minHitPct: 60, ttlMs: 60_000 }), 'ses_warm')
  assert.equal(pool.adopt({ accountId: 'main', now: NOW, minHitPct: 60, ttlMs: 60_000 }), null)
  assert.equal(pool.adopt({ accountId: 'main', now: NOW + 120_000, minHitPct: 60, ttlMs: 60_000 }), null)
})

test('cost accounting uses the gateway prices per million tokens', () => {
  const models = [{ id: 'deepseek-v4.1-flash', cost: { input: 0.15, cacheRead: 0.003, output: 0.6 } }]
  const price = priceOf(models, 'deepseek-v4.1-flash')
  const cost = estimateCost(price, { inputTokens: 1_000_000, cacheReadTokens: 1_000_000, outputTokens: 1_000_000 })
  assert.ok(Math.abs(cost - (0.15 + 0.003 + 0.6)) < 1e-9)
  const summary = summarizeUsage({
    'main::s1': { samples: [{ model: 'deepseek-v4.1-flash', inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }] },
  }, models)
  assert.equal(summary.samples, 1)
  assert.ok(Math.abs(summary.costUsd - 0.15) < 1e-9)
})

test('catalog normalization keeps chat models with tools and maps provider entries', () => {
  const raw = {
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash',
    type: 'chat',
    modalities: { input: ['text', 'image/png'] },
    capabilities: { tools: { supported: true }, reasoning: { supported: true, effort: ['low', 'high'] } },
    limit: { context: 1_000_000, output: 384_000 },
    cost: { text: { input: { price: 0.15, cache: { read: 0.003 } }, output: { price: 0.6 } } },
  }
  const model = normalizeModel(raw)
  assert.equal(model.contextWindow, 1_000_000)
  assert.deepEqual(model.input, ['text', 'image'])
  assert.deepEqual(model.efforts, ['low', 'high'])
  assert.equal(usableModels([raw, { id: 'img', type: 'image' }]).length, 1)
  const provider = toProviderModels([model])[0]
  assert.equal(provider.maxTokens, 384_000)
  assert.deepEqual(provider.reasoningEfforts, { low: 'low', high: 'high' })
})

test('reasoning efforts map only onto the levels llm-pi-ai accepts', () => {
  // hy4 advertises "none" + "high"; "none" is not a DSH level, so it aliases
  // onto "off" while keeping the gateway's own wire value.
  assert.deepEqual(reasoningEffortsOf(['none', 'high']), { off: 'none', high: 'high' })
  // "off" is the only level allowed to send nothing.
  assert.deepEqual(reasoningEffortsOf(['off', 'medium']), { off: null, medium: 'medium' })
  // An id with no level at all must vanish instead of failing the settings write.
  assert.equal(reasoningEffortsOf(['ultra']), null)
  assert.equal(reasoningEffortsOf([]), null)
  // Duplicates collapse, and an explicit "off" wins over the alias.
  assert.deepEqual(reasoningEffortsOf(['off', 'none']), { off: null })
  // A model left with no writable level omits the field rather than failing.
  const entry = toProviderModels([{ id: 'x', name: 'X', contextWindow: 1_000, maxOutput: 100, input: ['text'], efforts: ['ultra'] }])[0]
  assert.equal('reasoningEfforts' in entry, false)
})

test('the status endpoint accepts POST actions and rejects unknown ones', async () => {
  const calls = []
  const handler = createStatusHandler({
    getPayload: () => ({ ok: true }),
    actions: async (body) => {
      calls.push(body)
      if (body.action === 'bad') throw new Error('unknown action: bad')
      return { switched: body.action }
    },
  })
  const response = () => ({ status: null, body: null, writeHead(status) { this.status = status }, end(body) { this.body = body } })

  const ok = response()
  await handler({ method: 'POST', async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: 'switch', accountId: 'main' })) } }, ok)
  assert.equal(ok.status, 200)
  assert.equal(JSON.parse(ok.body).ok, true)
  assert.equal(calls[0].accountId, 'main')

  const bad = response()
  await handler({ method: 'POST', async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: 'bad' })) } }, bad)
  assert.equal(bad.status, 400)
})

test('a quota failure on the active account retries on the other one', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-failover-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const config = normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0, minRotationGapMs: 0, cacheTtlMs: 0 })
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 20 })
  const written = []
  const credentials = {
    async resolve(ref) {
      return { value: `key-for-${ref}`, source: 'test' }
    },
    async set(ref, value) {
      written.push({ ref, value })
    },
  }
  const router = createRouter({
    config,
    store,
    credentials,
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    routeIdFactory: (() => {
      let n = 0
      return () => `ses_${String((n += 1)).padStart(24, '0')}`
    })(),
    llmStream: () => (async function* () {
      yield { type: 'text-delta', text: 'from-backup' }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 0 } }
    })(),
    now: () => NOW,
  })

  const failing = async function* () {
    const error = new Error('quota exhausted')
    error.code = 'QUOTA'
    throw error
  }
  const chunks = []
  for await (const chunk of router.handleStream({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'session-x' }, () => failing())) {
    chunks.push(chunk)
  }
  assert.equal(chunks[0].text, 'from-backup')
  assert.equal(router.getActiveId(), 'backup')
  assert.ok(router.status().accounts.find((account) => account.id === 'main').state !== 'ready')
  assert.ok(written.some((entry) => entry.ref === 'OPENCODE_API_KEY' && entry.value === 'key-for-K2'))
  await store.dispose()
})


test('a context overflow is not retried and does not quarantine the model', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-context-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 20 })
  let retries = 0
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0, minRotationGapMs: 0, cacheTtlMs: 0 }),
    store,
    credentials: { async resolve(ref) { return { value: `key-for-${ref}`, source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    llmStream: () => {
      retries += 1
      return (async function* () {})()
    },
    now: () => NOW,
  })
  const overflow = async function* () {
    const error = new Error('context length exceeded')
    error.code = 'CONTEXT_WINDOW_EXCEEDED'
    error.status = 413
    throw error
  }
  await assert.rejects(async () => {
    for await (const chunk of router.handleStream({ provider: 'opencode-go', model: 'deepseek-v4.1-flash', sessionId: 'session-big' }, () => overflow())) {
      void chunk
    }
  })
  assert.equal(retries, 0, 'another account would get the same context error')
  assert.equal(router.getActiveId(), 'main')
  const main = router.status().accounts.find((account) => account.id === 'main')
  assert.deepEqual(main.quarantinedModels, [], 'the model must stay usable for shorter prompts')
  assert.equal(main.state, 'ready')
  await store.dispose()
})

test('quota pressure above the soft limit moves selection to the idle account', () => {
  const book = createBook(ACCOUNTS)
  const quota = {
    main: { usage: parseUsage({ usage: { monthly: { percent: 95 } } }) },
    backup: { usage: parseUsage({ usage: { monthly: { percent: 5 } } }) },
  }
  const choice = selectAccount({ book, accounts: ACCOUNTS, quota, model: 'm', pin: 'auto', softLimitPct: 90, now: NOW })
  assert.equal(choice.accountId, 'backup')
})

test('a plain 429 is throttling, not a spent quota', () => {
  const failure = classifyFailure({ status: 429, message: 'rate limited, slow down' })
  assert.equal(failure.kind, FAILURE.RATE_LIMIT)
  assert.equal(switchable(FAILURE.RATE_LIMIT), true)
  const book = createBook(ACCOUNTS)
  noteRateLimit(book, 'main', { now: NOW, retryAfterMs: 30_000 })
  assert.equal(blockedReason(book, 'main', 'm', NOW + 10_000)?.kind, 'rate-limit')
  assert.equal(blockedReason(book, 'main', 'm', NOW + 40_000), null)
})

test('the catalog request carries the account credential', async () => {
  let seen = null
  const result = await fetchCatalog({
    baseURL: 'https://gateway.invalid/v1',
    key: 'sk-test',
    fetchImpl: async (url, init) => {
      seen = { url, headers: init.headers }
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { etag: 'W/1' } })
    },
  })
  assert.equal(seen.url, 'https://gateway.invalid/v1/models')
  assert.equal(seen.headers.authorization, 'Bearer sk-test')
  assert.equal(result.etag, 'W/1')
})


test('a disabled account is kept in config but excluded from candidates', () => {
  const config = normalizeConfig({
    accounts: [{ id: 'main', keyRef: 'K1', enabled: false }, { id: 'backup', keyRef: 'K2' }],
  })
  assert.equal(config.accounts[0].enabled, false)
  assert.equal(config.accounts[1].enabled, true)
  const candidates = config.accounts.filter((account) => account.enabled !== false)
  assert.deepEqual(candidates.map((account) => account.id), ['backup'])
})

test('auto mode returns to the primary account once it is healthy again', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-primary-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  const credentials = {
    async resolve(ref) { return { value: `key-${ref}`, source: 'test' } },
    async set() {},
  }
  const router = createRouter({
    config: normalizeConfig({
      accounts: ACCOUNTS,
      decisionDedupeMs: 0,
      minRotationGapMs: 0,
      cacheTtlMs: 0,
      preferPrimary: true,
    }),
    store,
    credentials,
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    llmStream: () => (async function* () { yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } } })(),
    now: () => NOW,
  })
  await router.switchAccount('backup')
  assert.equal(router.getActiveId(), 'backup')
  for await (const chunk of router.handleStream({ provider: 'opencode-go', model: 'm', sessionId: 's1' }, async function* () {
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
  })) void chunk
  assert.equal(router.getActiveId(), 'main')
  await store.dispose()
})


test('preferPrimary is off by default', () => {
  const config = normalizeConfig({})
  assert.equal(config.preferPrimary, false)
  assert.equal(normalizeConfig({ preferPrimary: true }).preferPrimary, true)
})


test('the tail of the quota is still usable when every account is above the soft limit', () => {
  const book = createBook(ACCOUNTS)
  const quota = {
    main: { usage: parseUsage({ usage: { monthly: { percent: 96 } } }) },
    backup: { usage: parseUsage({ usage: { monthly: { percent: 95 } } }) },
  }
  const choice = selectAccount({ book, accounts: ACCOUNTS, quota, model: 'm', pin: 'auto', softLimitPct: 90, now: NOW })
  assert.equal(choice.accountId, 'backup')
  assert.equal(blockedReason(book, 'backup', 'm', NOW), null)
})


test('softLimitPct is 100 by default so quota is spent before switching', () => {
  assert.equal(normalizeConfig({}).softLimitPct, 100)
  assert.equal(normalizeConfig({ softLimitPct: 95 }).softLimitPct, 95)
})


test('removing an account drops it from config and clears the pin', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-remove-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0 }),
    store,
    credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    llmStream: () => (async function* () {})(),
    now: () => NOW,
  })
  await router.switchAccount('backup')
  assert.equal(router.getActiveId(), 'backup')
  const result = await router.removeAccount('backup')
  assert.deepEqual(result.remaining, ['main'])
  assert.equal(router.getActiveId(), null)
  assert.deepEqual(router.status().config.accounts.map((account) => account.id), ['main'])
  await store.dispose()
})


test('a spent account comes back once the usage window recovers', () => {
  const book = createBook(ACCOUNTS)
  noteExhausted(book, 'main', { now: NOW, until: NOW + 3_600_000, message: 'quota window is at 100%' })
  assert.equal(blockedReason(book, 'main', 'm', NOW + 1000)?.kind, 'exhausted')
  assert.equal(clearExhausted(book, 'main', { now: NOW + 5000 }), true)
  assert.equal(blockedReason(book, 'main', 'm', NOW + 5000), null)
  assert.equal(book.entries.main.revivedAt, NOW + 5000)
  // idempotent: nothing left to revive
  assert.equal(clearExhausted(book, 'main', { now: NOW + 9000 }), false)
})

test('401 and 403 are told apart, with Retry-After honoured', () => {
  const invalid = classifyFailure({ status: 401, message: 'invalid api key' })
  assert.equal(invalid.kind, FAILURE.AUTH)
  assert.equal(invalid.authKind, 'invalid-key')
  const notSubscribed = classifyFailure({ status: 403, message: 'no active OpenCode Go subscription' })
  assert.equal(notSubscribed.authKind, 'not-subscribed')
  const forbidden = classifyFailure({ status: 403, message: 'forbidden' })
  assert.equal(forbidden.authKind, 'forbidden')
  const seconds = classifyFailure({ status: 429, message: 'rate limited', providerRetryAfterMs: 15_000 })
  assert.equal(seconds.retryAfterMs, 15_000)
  const header = classifyFailure({ status: 429, message: 'too many requests', headers: { 'retry-after': '7' } })
  assert.equal(header.retryAfterMs, 7000)
  const date = new Date(Date.now() + 20_000).toUTCString()
  const fromDate = classifyFailure({ status: 429, message: 'throttled', headers: { 'retry-after': date } })
  assert.ok(fromDate.retryAfterMs >= 15_000 && fromDate.retryAfterMs <= 25_000)
})

test('a fully spent pool fails before the request leaves the machine', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-preflight-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  let dispatched = 0
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, exhaustedPct: 100, decisionDedupeMs: 0 }),
    store,
    credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ usage: parseUsage({ usage: { monthly: { percent: 100 } } }) }),
    llmStream: () => (async function* () {})(),
    now: () => NOW,
  })
  await router.refreshUsage()
  let thrown = null
  try {
    for await (const _chunk of router.handleStream({ provider: 'opencode-go', model: 'm', sessionId: 's1' }, async function* () {
      dispatched += 1
      yield { type: 'text-delta', text: 'hi' }
    })) void _chunk
  } catch (error) { thrown = error }
  assert.ok(thrown, 'expected a quota error')
  assert.equal(thrown.code, 'QUOTA')
  assert.equal(dispatched, 0)
  await store.dispose()
})


test('every recorded sample carries its own cost', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-cost-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0 }),
    store,
    credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    llmStream: () => (async function* () {})(),
    now: () => NOW,
  })
  for await (const chunk of router.handleStream({ provider: 'opencode-go', model: 'm1', sessionId: 's-cost' }, async function* () {
    yield { type: 'text-delta', text: 'hi' }
    yield { type: 'usage', usage: { inputTokens: 100, cacheReadTokens: 900, outputTokens: 50 } }
  })) void chunk
  const session = router.status().sessions.find((entry) => entry.samples?.length > 0)
  assert.ok(session, 'expected a recorded sample')
  assert.equal(typeof session.samples.at(-1).costUsd, 'number')
  await store.dispose()
})


test('disabling the active account moves traffic away on the next request', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-disable-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0 }),
    store,
    credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ error: 'offline', at: NOW }),
    llmStream: () => (async function* () {})(),
    now: () => NOW,
  })
  const run = async (session) => {
    for await (const chunk of router.handleStream({ provider: 'opencode-go', model: 'm', sessionId: session }, async function* () {
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    })) void chunk
  }
  await run('s-disable-1')
  assert.equal(router.getActiveId(), 'main')
  await router.applyConfig({
    accounts: [
      { id: 'main', label: 'main', keyRef: 'K1', plan: 'go', enabled: false },
      { id: 'backup', label: 'backup', keyRef: 'K2', plan: 'go', enabled: true },
    ],
  })
  await run('s-disable-2')
  assert.equal(router.getActiveId(), 'backup')
  await store.dispose()
})

test('quotaSnapshot exposes the windows used for polling', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-snapshot-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
  const router = createRouter({
    config: normalizeConfig({ accounts: ACCOUNTS, decisionDedupeMs: 0 }),
    store,
    credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
    usageFetcher: async () => ({ usage: parseUsage({ usage: { rolling: { percent: 95 }, weekly: { percent: 50 }, monthly: { percent: 20 } } }) }),
    llmStream: () => (async function* () {})(),
    now: () => NOW,
  })
  await router.refreshUsage()
  const snapshot = router.quotaSnapshot()
  assert.equal(snapshot.main.rolling.pct, 95)
  assert.equal(snapshot.main.weekly.pct, 50)
  await store.dispose()
})

test('a corrupted state file cannot crash the cost rollup', () => {
  const summary = summarizeUsage({
    s1: { samples: [null, 'x', { model: null, inputTokens: NaN, cacheReadTokens: -5, outputTokens: 'y' }] },
    s2: null,
    s3: { samples: [{ model: 'deepseek-v4.1-flash', inputTokens: 10, cacheReadTokens: 5, outputTokens: 2 }] },
  }, normalizeConfig({}))
  assert.ok(Number.isFinite(summary.costUsd))
  assert.ok(Array.isArray(summary.byModel))
})

test('handleHeaders accepts a plain object as well as a Headers instance', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-headers-'))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 4 })
  try {
    const router = createRouter({
      config: normalizeConfig({ accounts: ACCOUNTS }),
      store,
      credentials: { async resolve() { return { value: 'k', source: 'test' } }, async set() {} },
      usageFetcher: async () => ({ usage: null }),
      llmStream: () => (async function* () {})(),
      now: () => NOW,
    })
    const decision = router.handleHeaders({ 'x-opencode-session': 'plain-object-session' }, { sessionId: 'plain-object-session' })
    assert.ok(decision && typeof decision === 'object')
  } finally {
    // Let the debounced state write land before the temp directory goes away.
    await store.dispose()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a credentials service registered after activation is picked up on demand', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-lazy-cred-'))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 4 })
  let service = null
  let seenKey = null
  try {
    const router = createRouter({
      config: normalizeConfig({ accounts: ACCOUNTS }),
      store,
      credentials: () => service,
      usageFetcher: async ({ key }) => { seenKey = key; return { usage: { rolling: { percent: 10 } } } },
      llmStream: () => (async function* () {})(),
      now: () => NOW,
    })
    // Before the service exists there is no key and no refresh.
    await assert.rejects(router.setAccountKey('main', 'sk-late-0123456789abcdef'))
    service = {
      async resolve(ref) { return { value: 'sk-late-' + ref, source: 'test' } },
      async set() {},
    }
    // The same router must start resolving without being recreated.
    await router.setAccountKey('main', 'sk-late-0123456789abcdef')
    await router.refreshUsage(['main'])
    assert.equal(seenKey, 'sk-late-K1')
    assert.equal(router.status().accounts[0].keyConfigured, true)
  } finally {
    await store.dispose()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a credential the gateway rejects falls back to the anonymous catalog', async () => {
  const calls = []
  const result = await fetchCatalog({
    baseURL: 'https://gateway.invalid/v1',
    key: 'sk-stale',
    etag: 'W/1',
    fetchImpl: async (_url, init) => {
      calls.push(init.headers)
      if (init.headers.authorization) return new Response('unauthorized', { status: 401 })
      return new Response(JSON.stringify({
        data: [{
          id: 'deepseek-v4.1-flash-fast',
          name: 'DeepSeek V4.1 Flash 1214 Fast',
          type: 'chat',
          capabilities: { tools: { supported: true } },
        }],
      }), { status: 200, headers: { etag: 'W/2' } })
    },
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].authorization, 'Bearer sk-stale')
  assert.equal(calls[1].authorization, undefined)
  assert.equal(calls[1]['if-none-match'], undefined)
  assert.equal(result.error, undefined)
  assert.ok(result.models.some((model) => model.id === 'deepseek-v4.1-flash-fast'))
})
