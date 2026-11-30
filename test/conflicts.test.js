import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { COMPETITORS, detectConflicts } from '../lib/conflicts.js'

test('a profile without competitors reports no conflict', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-conflicts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'package.json'), JSON.stringify({ dependencies: { 'some-plugin': '1.0.0' } }))
  const result = await detectConflicts({ profileDir: dir })
  assert.deepEqual(result.packages, [])
})

test('a competitor declared in the profile dependencies is detected', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-conflicts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    dependencies: { 'dsh-opencode-go': '0.5.2' },
    dsh: { profile: { bundles: ['dsh-opencode-routing'] } },
  }))
  const result = await detectConflicts({ profileDir: dir })
  const names = result.packages.map((item) => item.name).sort()
  assert.deepEqual(names, ['dsh-opencode-go', 'dsh-opencode-routing'])
})

test('a competitor present only in node_modules is detected', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cache-router-conflicts-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'node_modules', 'dsh-opencode-session'), { recursive: true })
  await writeFile(join(dir, 'node_modules', 'dsh-opencode-session', 'package.json'), JSON.stringify({
    name: 'dsh-opencode-session',
    version: '1.2.3',
  }))
  const result = await detectConflicts({ profileDir: dir })
  assert.equal(result.packages.length, 1)
  assert.equal(result.packages[0].version, '1.2.3')
  assert.equal(result.packages[0].source, 'node_modules')
})

test('the competitor list covers the four published routing plugins', () => {
  for (const name of ['dsh-opencode-go', 'dsh-opencode-go-router', 'dsh-opencode-routing', 'dsh-opencode-session']) {
    assert.ok(COMPETITORS.includes(name), `${name} must be watched`)
  }
})
