import assert from 'node:assert/strict'
import test from 'node:test'

/**
 * Render-time smoke test for the Client half. There is no browser here, so this
 * uses a minimal React stub: it does not verify layout, but it does prove the
 * component tree builds without touching undefined fields for the loading,
 * empty, populated, wiring-failure and stale states.
 *
 * Assertions stay ASCII-only so an editor or console with a legacy code page
 * cannot corrupt the expectations.
 */

const intervals = []
globalThis.setInterval = (fn) => {
  intervals.push(fn)
  return intervals.length
}
globalThis.clearInterval = () => {}

// The panel fetches during render, after `loadPanel` returned, so the fetch
// stub must stay reachable instead of being installed only around the import.
const realFetch = globalThis.fetch.bind(globalThis)
let activeFetch = null
globalThis.fetch = (...args) => (activeFetch === null ? realFetch(...args) : activeFetch(...args))

function makeReactStub() {
  const createElement = (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false),
  })
  return {
    createElement,
    useState: (initial) => [initial, () => {}],
    useEffect: (fn) => {
      fn()
    },
    useSyncExternalStore: (subscribe, getSnapshot) => {
      subscribe(() => {})
      return getSnapshot()
    },
  }
}

function textOf(tree) {
  const parts = []
  const collect = (node) => {
    if (node === null || node === undefined || node === false) return
    if (typeof node === 'string' || typeof node === 'number') {
      parts.push(String(node))
      return
    }
    if (Array.isArray(node)) {
      node.forEach(collect)
      return
    }
    if (typeof node !== 'object') return
    if (typeof node.type === 'function') {
      collect(node.type(node.props))
      return
    }
    collect(node.children)
    for (const value of Object.values(node.props ?? {})) {
      if (Array.isArray(value)) collect(value)
    }
  }
  collect(tree)
  return parts.join(' ')
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function loadPanel({ payload, fetchImpl }) {
  const React = makeReactStub()
  const captured = []
  let loaded = null
  const previousWindow = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load({ factory }) {
        loaded = factory((id) => {
          if (id === 'react') return React
          throw new Error(`unexpected module request: ${id}`)
        })
      },
    },
  }
  let calls = 0
  activeFetch = fetchImpl ?? (async () => {
    calls += 1
    return { ok: true, json: async () => (typeof payload === 'function' ? payload(calls) : payload) }
  })

  try {
    await import(`../client.js?case=${Math.random()}`)
    assert.ok(loaded, 'the loader must hand back a client module')
    const ctx = {
      effect: (fn) => fn(),
      locale: {
        register: () => () => {},
        bind: () => (key) => key,
        getSnapshot: () => ({ active: 'en' }),
        subscribe: () => () => {},
      },
      slots: {
        inject: (_name, callback) => callback(),
        register: (options, component) => {
          captured.push({ component, options })
          return () => {}
        },
      },
    }
    loaded.apply(ctx)
    const section = captured.find((entry) => entry.options?.name === 'settings.section') ?? captured[0]
    if (section) section.all = captured
    return section
  } finally {
    globalThis.window = previousWindow
  }
}

/** Render once (starts the first poll), let it settle, render the settled tree. */
async function renderSettled(registration) {
  const props = { close: () => {} }
  registration.component(props)
  await flush()
  return registration.component(props)
}

const baseStatus = {
  ok: true,
  mode: 'enabled',
  effectiveMode: 'enabled',
  wiring: { headers: true, stream: true, web: true },
  config: { providers: ['opencode-go'], warmThresholdPct: 30 },
  stats: { requests: 0, rotations: 0, keeps: 0, creates: 0, passes: 0, byReason: {} },
  conflicts: { checkedAt: 1, packages: [] },
  sessions: [],
  recent: [],
  startedAt: Date.now() - 1000,
  plugin: { name: 'dsh-opencode-cache-router', version: '0.2.0' },
  lastError: null,
  accounts: [],
  catalog: { count: 31, updatedAt: Date.now() - 60_000, models: [] },
  report: { range: '7d', updatedAt: Date.now() - 120_000, data: { requests: 92, inputTokens: 1000, outputTokens: 20, cacheReadTokens: 500, costUsd: 0.04, byModel: [{ model: 'hungerg-free', requests: 92, costUsd: 0.04 }] } },
  cost: null,
}

test('the panel registers the settings section it owns', async () => {
  const registration = await loadPanel({ payload: baseStatus })
  assert.equal(registration.options.id, 'opencode-cache-router')
  assert.equal(registration.options.order, 22)
})

test('the empty state names the routes it watches instead of showing zero cards', async () => {
  const registration = await loadPanel({ payload: baseStatus })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('No OpenCode Go request'))
  assert.ok(text.includes('opencode-go'))
})

test('a populated snapshot renders one row per session with tokens and trend', async () => {
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      stats: { requests: 7, rotations: 1, keeps: 5, creates: 1, passes: 1, byReason: { warm: 4, 'cache-miss': 1 } },
      sessions: [{
        id: 'session-abcdef0000cdef',
        account: 'main',
        routeId: 'ses_0123456789abcdef01234567',
        rotations: 1,
        lastRotateAt: Date.now() - 60_000,
        lastHitPct: 47.9,
        lastDecision: { action: 'rotate', reason: 'cache-miss', at: Date.now() },
        samples: [
          { hitPct: 0, ttftMs: 2000, inputTokens: 1098, cacheReadTokens: 0, outputTokens: 3 },
          { hitPct: 47.9, ttftMs: 3665, inputTokens: 1114, cacheReadTokens: 1024, outputTokens: 2 },
        ],
      }],
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('ses_012345'))
  assert.ok(text.includes('1,024 / 2,138 tokens'))
  assert.ok(/0%.*48%/.test(text))
  assert.ok(text.includes('cache cold'))
  assert.ok(text.includes('Rotations'))
  assert.ok(text.includes('main'))
})

test('the official usage export is rendered with its settled numbers', async () => {
  const registration = await loadPanel({ payload: baseStatus })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('Official usage'))
  assert.ok(text.includes('92'))
  assert.ok(text.includes('hungerg-free'))
})

test('missing Host wiring is reported instead of looking healthy', async () => {
  const registration = await loadPanel({
    payload: { ...baseStatus, wiring: { headers: false, stream: true, web: true } },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('Host hooks did not all register'))
})

test('a failed poll keeps the last snapshot and says so', async () => {
  let fail = false
  const registration = await loadPanel({
    fetchImpl: async () => {
      if (fail) throw new Error('socket closed')
      return { ok: true, json: async () => ({ ...baseStatus, stats: { ...baseStatus.stats, requests: 3, keeps: 3 } }) }
    },
  })
  const first = textOf(await renderSettled(registration))
  assert.ok(first.includes('Requests'))

  fail = true
  const poll = intervals.at(-1)
  assert.equal(typeof poll, 'function', 'the panel must poll the status endpoint')
  await poll()
  await flush()
  const text = textOf(registration.component({ close: () => {} }))
  assert.ok(text.includes('Connection lost'))
  assert.ok(text.includes('socket closed'))
})

test('the quota trend renders for an account with history', async () => {
  const now = Date.now()
  const iso = (offset) => new Date(now + offset).toISOString()
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      accounts: [{
        id: 'main',
        label: 'Main',
        plan: 'go',
        state: 'ready',
        enabled: true,
        keyConfigured: true,
        usedPct: 95,
        checkedAt: now,
        usage: {
          rolling: { pct: 10, resetsAt: iso(2 * 3_600_000) },
          weekly: { pct: 40, resetsAt: iso(2 * 86_400_000) },
          monthly: { pct: 95, resetsAt: iso(7 * 86_400_000) },
        },
        history: [
          { at: now - 2 * 3_600_000, rolling: 5, weekly: 30, monthly: 90 },
          { at: now - 3_600_000, rolling: 8, weekly: 35, monthly: 93 },
          { at: now, rolling: 10, weekly: 40, monthly: 95 },
        ],
        projection: { monthly: { pct: 95, ratePerHour: 1.2, etaMs: 4 * 3_600_000, spanMs: 7_200_000, samples: 3 } },
      }],
      report: {
        ...baseStatus.report,
        data: {
          ...baseStatus.report.data,
          byDay: [
            { day: '2026-12-05', requests: 10, costUsd: 1.2 },
            { day: '2026-12-06', requests: 20, costUsd: 2.4 },
          ],
        },
      },
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(!text.includes('t is not defined'), 'the trend chart must not throw')
  assert.ok(text.includes('Account usage trend'), 'text was: ' + text.slice(0, 400))
  assert.ok(text.includes('95%'))
  assert.ok(text.includes('Official usage trend'))
})

test('quota alerts and localized error codes show up on the account card', async () => {
  const now = Date.now()
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      accounts: [{
        id: 'backup',
        label: 'Backup',
        plan: 'go',
        state: 'auth-blocked',
        enabled: true,
        keyConfigured: true,
        usedPct: 95,
        checkedAt: now,
        usage: { rolling: { pct: 10 }, weekly: { pct: 60 }, monthly: { pct: 95 } },
        history: [],
        projection: {},
        alert: { level: 'crit', window: 'monthly', pct: 95, etaMs: 30 * 60_000 },
        errorCode: 'invalid-key',
        lastError: 'raw provider text',
      }],
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('Quota critical'))
  assert.ok(text.includes('API key is invalid or revoked'))
  assert.ok(!text.includes('raw provider text'), 'a known code wins over the raw message')
})

test('an available update renders the notice with a release link', async () => {
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      update: {
        checkedAt: Date.now(),
        latest: '0.6.0',
        url: 'https://github.com/seventqiyan/dsh-opencode-cache-router/releases/tag/v0.6.0',
        available: true,
        command: 'dsh plugin --profile <profile> add https://example.test/pkg.tgz',
      },
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.includes('New version'))
  assert.ok(text.includes('0.6.0'))
  assert.ok(text.includes('View release'))
})

test('the active account is rendered first among the account cards', async () => {
  const now = Date.now()
  const base = {
    plan: 'go', state: 'ready', enabled: true, keyConfigured: true, checkedAt: now,
    usage: { rolling: { pct: 10, resetsAt: new Date(now + 3_600_000).toISOString() } },
    history: [], projection: {}, alert: null,
  }
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      activeAccount: 'main',
      accounts: [
        { ...base, id: 'backup', label: 'Backup', usedPct: 50 },
        { ...base, id: 'main', label: 'Main', usedPct: 10 },
      ],
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(text.indexOf('Main') < text.indexOf('Backup'), 'the active account should come first')
})

test('the sidebar quota card survives switching to an account with an alert', async () => {
  const now = Date.now()
  const base = {
    plan: 'go', state: 'ready', enabled: true, keyConfigured: true, checkedAt: now,
    usage: {
      rolling: { pct: 10, resetsAt: new Date(now + 3_600_000).toISOString() },
      weekly: { pct: 60, resetsAt: new Date(now + 86_400_000).toISOString() },
      monthly: { pct: 95, resetsAt: new Date(now + 7 * 86_400_000).toISOString() },
    },
    history: [], projection: {},
  }
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      activeAccount: 'backup',
      accounts: [
        { ...base, id: 'main', label: 'Main', alert: null },
        { ...base, id: 'backup', label: 'Backup', alert: { level: 'crit', window: 'monthly', pct: 95, etaMs: null } },
      ],
    },
  })
  const footer = registration.all.find((entry) => entry.options?.name === 'sidebar.footer.action')
  assert.ok(footer, 'footer slot must be registered')
  footer.component({ wide: true })
  await flush()
  const wide = textOf(footer.component({ wide: true }))
  assert.ok(wide.includes('Backup'))
  assert.ok(wide.includes('‹'))
})

test('corrupted status payloads degrade instead of blanking the panel', async () => {
  const registration = await loadPanel({
    payload: {
      ...baseStatus,
      accounts: [null, { id: null, label: 9, usage: { rolling: { pct: 'x' }, weekly: null }, history: 'nope', alert: { level: 'weird' } }],
      sessions: [null, { id: null, samples: [null, { at: 'x', hitPct: 'y' }] }],
      catalog: { models: [null, { id: null }], drift: { missing: 'x' }, newIds: 'nope' },
      report: { data: { byDay: [null, { day: null, costUsd: 'x' }], byModel: null } },
      update: { available: true, latest: null, url: 'javascript:alert(1)', command: 42 },
    },
  })
  const text = textOf(await renderSettled(registration))
  assert.ok(!text.includes('failed to render'), text.slice(0, 200))
  assert.ok(!text.toLowerCase().includes('javascript:'), 'non-http(s) update links must be dropped')
})
