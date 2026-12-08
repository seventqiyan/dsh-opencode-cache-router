import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createRouter, HEADER } from '../index.js'
import { normalizeConfig } from '../lib/config.js'
import { createState } from '../lib/state.js'

async function harness(t, overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-host-'))
  t.after(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  const clock = { t: 1_800_000_000_000 }
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 50 })
  let minted = 0
  const router = createRouter({
    config: normalizeConfig({ decisionDedupeMs: 0, minRotationGapMs: 0, ...overrides }),
    store,
    now: () => clock.t,
    routeIdFactory: () => `ses_${String((minted += 1)).padStart(24, '0')}`,
  })
  return { router, store, clock }
}

function headersFor(sessionId) {
  return new Headers({ [HEADER]: sessionId })
}

async function consume(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(chunk)
  return chunks
}

test('the first dispatch of a Session stamps a fresh routing id', async (t) => {
  const { router, clock } = await harness(t)
  const headers = headersFor('session-1')
  const entry = router.handleHeaders({ provider: 'opencode-go', model: 'deepseek-v4', sessionId: 'session-1' }, headers)
  assert.equal(entry.action, 'create')
  assert.equal(entry.reason, 'bootstrap')
  assert.equal(headers.get(HEADER), 'ses_000000000000000000000001')
  assert.equal(router.status().stats.creates, 1)
  clock.t += 1
})

test('a measured warm turn keeps the routing id', async (t) => {
  const { router, store, clock } = await harness(t)
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-2' }, headersFor('session-2'))
  clock.t += 5_000
  await consume(router.handleStream({ provider: 'opencode-go', sessionId: 'session-2', model: 'deepseek-v4' }, async function* () {
    yield { type: 'text-delta', text: 'hello' }
    yield { type: 'usage', usage: { inputTokens: 200, outputTokens: 40, cacheReadTokens: 800 } }
  }))
  const sample = store.get('session-2').samples.at(-1)
  assert.equal(sample.hitPct, 80)

  clock.t += 60_000
  const headers = headersFor('session-2')
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-2' }, headers)
  assert.equal(entry.action, 'keep')
  assert.equal(entry.reason, 'warm')
  assert.equal(headers.get(HEADER), store.get('session-2').routeId)
})

test('the prefill turn after a new route is not counted against it', async (t) => {
  const { router, store, clock } = await harness(t)
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-3a' }, headersFor('session-3a'))
  clock.t += 5_000
  await consume(router.handleStream({ provider: 'opencode-go', sessionId: 'session-3a' }, async function* () {
    yield { type: 'text-delta', text: 'prefill' }
    yield { type: 'usage', usage: { inputTokens: 9_000, outputTokens: 30, cacheReadTokens: 100 } }
  }))
  assert.equal(store.get('session-3a').coldStreak, 0)
  clock.t += 60_000
  const headers = headersFor('session-3a')
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-3a' }, headers)
  assert.equal(entry.action, 'keep')
  assert.equal(entry.reason, 'settling')
  assert.equal(headers.get(HEADER), store.get('session-3a').routeId)
})

test('rotation waits for two counted cold turns', async (t) => {
  const { router, store, clock } = await harness(t)
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-3' }, headersFor('session-3'))
  const before = store.get('session-3').routeId
  const cold = () => (async function* () {
    yield { type: 'text-delta', text: 'cold' }
    yield { type: 'usage', usage: { inputTokens: 9_000, outputTokens: 30, cacheReadTokens: 100 } }
  })()

  const decisions = []
  for (let round = 0; round < 3; round += 1) {
    clock.t += 5_000
    await consume(router.handleStream({ provider: 'opencode-go', sessionId: 'session-3' }, () => cold()))
    clock.t += 60_000
    decisions.push(router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-3' }, headersFor('session-3')))
  }

  const [afterPrefill, afterFirstCold, afterSecondCold] = decisions
  assert.equal(afterPrefill.reason, 'settling')
  assert.equal(afterFirstCold.reason, 'settling')
  assert.equal(afterSecondCold.action, 'rotate')
  assert.equal(afterSecondCold.reason, 'cache-miss')
  assert.equal(store.get('session-3').rotations, 1)
  assert.equal(store.get('session-3').coldStreak, 0)
  assert.notEqual(afterSecondCold.routeId, before)
})

test('auxiliary calls carry the routing header even when the Host sent none', async (t) => {
  const { router, store } = await harness(t)
  const headers = new Headers()
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-compact', purpose: 'compaction' }, headers)
  assert.equal(entry.reason, 'aux-call')
  assert.equal(entry.action, 'create')
  const routeId = store.get('session-compact')?.routeId
  assert.ok(routeId)
  assert.equal(headers.get(HEADER), routeId)

  const second = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-compact', purpose: 'compaction' }, headers)
  assert.equal(second.action, 'keep')
  assert.equal(second.reason, 'aux-call')
  assert.equal(headers.get(HEADER), routeId, 'an auxiliary call must reuse the route, not rotate it')
})

test('an auxiliary call without a Session id stays header-less and passes', async (t) => {
  const { router } = await harness(t)
  const headers = new Headers()
  const entry = router.handleHeaders({ provider: 'opencode-go', purpose: 'compaction' }, headers)
  assert.equal(entry.action, 'pass')
  assert.equal(entry.reason, 'aux-call')
  assert.equal(headers.get(HEADER), null)
})

test('non-target providers keep their header untouched', async (t) => {
  const { router } = await harness(t)
  const headers = new Headers({ [HEADER]: 'deepseek-account-session' })
  const entry = router.handleHeaders({ provider: 'deepseek-account', sessionId: 'session-5' }, headers)
  assert.equal(entry.reason, 'not-target')
  assert.equal(headers.get(HEADER), 'deepseek-account-session')
})

test('observe mode records the decision but writes nothing', async (t) => {
  const { router, store } = await harness(t, { mode: 'observe' })
  const headers = headersFor('session-6')
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-6' }, headers)
  assert.equal(entry.reason, 'observe')
  assert.equal(entry.applied, false)
  assert.equal(headers.get(HEADER), 'session-6')
  assert.equal(store.get('session-6'), null)
  assert.equal(router.status().recent.at(0).reason, 'observe')
})

test('a foreign header is respected unless override is configured', async (t) => {
  const { router } = await harness(t)
  const headers = new Headers({ [HEADER]: 'ses_third_party' })
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-7' }, headers)
  assert.equal(entry.reason, 'foreign-header')
  assert.equal(headers.get(HEADER), 'ses_third_party')
})

test('dryRun computes the decision without creating state', async (t) => {
  const { router, store } = await harness(t, { mode: 'dryRun' })
  const headers = headersFor('session-8')
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-8' }, headers)
  assert.equal(entry.action, 'create')
  assert.equal(entry.applied, false)
  assert.equal(headers.get(HEADER), 'session-8')
  assert.equal(store.get('session-8'), null)
})

test('a retried dispatch inside the dedupe window does not rotate twice', async (t) => {
  const { router, store, clock } = await harness(t, { decisionDedupeMs: 5_000 })
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-9' }, headersFor('session-9'))
  const route = store.get('session-9').routeId
  clock.t += 10
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-9' }, headersFor('session-9'))
  assert.equal(store.get('session-9').routeId, route)
  assert.equal(store.get('session-9').rotations, 0)
  assert.equal(router.status().recent.at(0).reason, 'dedupe')
})

test('streams of non-target providers pass through byte for byte', async (t) => {
  const { router } = await harness(t)
  const original = [{ type: 'text-delta', text: 'x' }, { type: 'usage', usage: { inputTokens: 1 } }]
  const seen = await consume(router.handleStream({ provider: 'deepseek-account', sessionId: 'session-10' }, async function* () {
    for (const chunk of original) yield chunk
  }))
  assert.deepEqual(seen, original)
  assert.equal(router.status().sessions.length, 0)
})

test('coexisting plugins force observe-only and surface in the status', async (t) => {
  const { router, store } = await harness(t)
  router.setConflicts([{ name: 'dsh-opencode-go-router', version: '0.7.1', source: 'node_modules' }])
  const headers = headersFor('session-11')
  const entry = router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-11' }, headers)
  assert.equal(entry.reason, 'coexistence-guard')
  assert.equal(headers.get(HEADER), 'session-11')
  assert.equal(store.get('session-11'), null)
  const status = router.status()
  assert.equal(status.effectiveMode, 'observe')
  assert.equal(status.conflicts.packages[0].name, 'dsh-opencode-go-router')
})

test('the first turn reports its own freshly written header as own', async (t) => {
  const { router } = await harness(t)
  router.handleHeaders({ provider: 'opencode-go', sessionId: 'session-12' }, headersFor('session-12'))
  const entry = router.status().recent.at(0)
  assert.equal(entry.action, 'create')
  // The record is written after the header, so classifying it against the stale
  // pre-creation Session reported "foreign" on every first turn.
  assert.equal(entry.header, 'own')
})

test('a selection made before the catalog arrives fails instead of widening the picker', async (t) => {
  const { router } = await harness(t)
  // No refreshCatalog ran, so nothing matches and the old code would have
  // unset the models override, exposing the whole bundled catalogue.
  await assert.rejects(() => router.applyModelFilter(['hy4']), /gateway catalog/)
})

test('changing apiKeyRef re-mirrors the active key into the new reference', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-mirror-'))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 5 })
  t.after(async () => {
    await store.dispose()
    await rm(dir, { recursive: true, force: true })
  })
  const vault = { ACCOUNT_1: 'key-main-000000000001', ACCOUNT_2: 'key-backup-0000002' }
  const credentials = {
    async resolve(ref) {
      return vault[ref] ? { value: vault[ref], source: 'test' } : undefined
    },
    async set(ref, value) {
      vault[ref] = value
    },
  }
  const raw = {
    providerId: 'opencode-go',
    apiKeyRef: 'MIRROR_A',
    activeAccount: 'main',
    accounts: [
      { id: 'main', keyRef: 'ACCOUNT_1' },
      { id: 'backup', keyRef: 'ACCOUNT_2' },
    ],
  }
  const router = createRouter({
    config: normalizeConfig(raw),
    rawConfig: raw,
    store,
    credentials,
  })

  await router.ensureActive()
  assert.equal(vault.MIRROR_A, 'key-main-000000000001')

  // The provider reads a different name now; the same key must land there too,
  // or every dispatch authenticates with whatever that reference last held.
  await router.applyConfig({ apiKeyRef: 'MIRROR_B' })
  await router.ensureActive()
  assert.equal(vault.MIRROR_B, 'key-main-000000000001')
})
