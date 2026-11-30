import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createState, STATE_VERSION } from '../lib/state.js'

async function withDir(run) {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-state-'))
  try {
    await run(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('state round-trips Sessions across a restart', async () => {
  await withDir(async (dir) => {
    const path = join(dir, 'state.json')
    const first = createState({ path, maxSessions: 10 })
    first.put('session-a', { routeId: 'ses_a', lastActivityAt: 1, samples: [] })
    first.count('create', 'bootstrap')
    await first.dispose()

    const second = createState({ path, maxSessions: 10 })
    assert.equal(second.get('session-a').routeId, 'ses_a')
    assert.equal(second.view().stats.requests, 1)
    assert.equal(second.view().stats.creates, 1)
    await second.dispose()
  })
})

test('a damaged state file is moved aside and replaced by an empty state', async () => {
  await withDir(async (dir) => {
    const path = join(dir, 'state.json')
    await writeFile(path, '{ not json', 'utf8')
    const warnings = []
    const store = createState({ path, maxSessions: 10, warn: (message) => warnings.push(message) })
    assert.equal(store.get('session-a'), null)
    assert.equal(warnings.length, 1)
    const entries = await readdir(dir)
    assert.ok(entries.some((name) => name.startsWith('state.json.corrupt-')))
    await store.dispose()
    const written = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(written.version, STATE_VERSION)
  })
})

test('state evicts the least recently active Sessions past the bound', async () => {
  await withDir(async (dir) => {
    const path = join(dir, 'state.json')
    const store = createState({ path, maxSessions: 2 })
    store.put('old', { routeId: 'ses_1', lastActivityAt: 10 })
    store.put('middle', { routeId: 'ses_2', lastActivityAt: 20 })
    store.put('new', { routeId: 'ses_3', lastActivityAt: 30 })
    assert.equal(store.get('old'), null)
    assert.equal(store.get('middle').routeId, 'ses_2')
    assert.equal(store.get('new').routeId, 'ses_3')
    await store.dispose()
  })
})

test('state counts every action bucket', async () => {
  await withDir(async (dir) => {
    const store = createState({ path: join(dir, 'state.json'), maxSessions: 10 })
    store.count('create', 'bootstrap')
    store.count('keep', 'warm')
    store.count('rotate', 'cache-miss')
    store.count('pass', 'not-target')
    const stats = store.view().stats
    assert.equal(stats.requests, 4)
    assert.equal(stats.creates, 1)
    assert.equal(stats.keeps, 1)
    assert.equal(stats.rotations, 1)
    assert.equal(stats.passes, 1)
    assert.equal(stats.byReason.warm, 1)
    await store.dispose()
  })
})
