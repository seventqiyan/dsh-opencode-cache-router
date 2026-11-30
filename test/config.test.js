import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULTS, normalizeConfig } from '../lib/config.js'

test('normalizeConfig returns defaults for an empty row', () => {
  const config = normalizeConfig(undefined)
  assert.deepEqual([...config.providers], [...DEFAULTS.providers])
  assert.equal(config.mode, 'enabled')
  assert.equal(config.warmThresholdPct, 30)
  assert.equal(config.foreignHeader, 'respect')
  assert.equal(config.allowCoexistence, false)
  assert.equal(Object.isFrozen(config), true)
})

test('normalizeConfig clamps numbers and rejects unknown enum values', () => {
  const config = normalizeConfig({
    warmThresholdPct: 900,
    minRotationGapMs: -5,
    maxSamples: 0,
    maxSessions: 1e9,
    mode: 'turbo',
    foreignHeader: 'ignore',
    allowCoexistence: 'yes',
  })
  assert.equal(config.warmThresholdPct, 100)
  assert.equal(config.minRotationGapMs, 0)
  assert.equal(config.maxSamples, 1)
  assert.equal(config.maxSessions, 2000)
  assert.equal(config.mode, 'enabled')
  assert.equal(config.foreignHeader, 'respect')
  assert.equal(config.allowCoexistence, false)
})

test('normalizeConfig cleans provider lists and state paths', () => {
  const config = normalizeConfig({
    providers: [' opencode-go ', '', 42, 'opencode-go', 'custom'],
    statePath: '   ',
  })
  assert.deepEqual([...config.providers], ['opencode-go', 'custom'])
  assert.equal(config.statePath, null)
  assert.deepEqual([...normalizeConfig({ providers: [] }).providers], ['opencode-go'])
})
