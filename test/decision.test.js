import assert from 'node:assert/strict'
import test from 'node:test'

import { ACTIONS, REASONS, classifyHeader, decide, lastHitPct } from '../lib/decision.js'
import { normalizeConfig } from '../lib/config.js'

const NOW = 1_800_000_000_000

function session(overrides = {}) {
  return {
    routeId: 'ses_current',
    createdAt: NOW - 600_000,
    lastActivityAt: NOW - 1_000,
    lastRotateAt: null,
    lastDecisionAt: NOW - 60_000,
    rotations: 0,
    samples: [{ hitPct: 80 }],
    ...overrides,
  }
}

function run(overrides = {}) {
  const pick = (key, fallback) => (Object.hasOwn(overrides, key) ? overrides[key] : fallback)
  return decide({
    config: normalizeConfig(overrides.config),
    provider: pick('provider', 'opencode-go'),
    sessionId: pick('sessionId', 'session-1'),
    purpose: overrides.purpose,
    headerValue: pick('headerValue', 'session-1'),
    session: pick('session', session()),
    conflicts: pick('conflicts', []),
    now: pick('now', NOW),
  })
}

test('non-target providers are passed through untouched', () => {
  const result = run({ provider: 'deepseek-account' })
  assert.equal(result.action, ACTIONS.PASS)
  assert.equal(result.reason, REASONS.NOT_TARGET)
})

test('auxiliary calls reuse the Session route so they carry the header', () => {
  const result = run({ purpose: 'auto-review' })
  assert.equal(result.action, ACTIONS.KEEP)
  assert.equal(result.reason, REASONS.AUX_CALL)
})

test('an auxiliary call without a Session id is passed through', () => {
  const result = run({ purpose: 'auto-review', sessionId: null, headerValue: null })
  assert.equal(result.action, ACTIONS.PASS)
  assert.equal(result.reason, REASONS.AUX_CALL)
})

test('a call without a Session id is passed through', () => {
  const result = run({ sessionId: null, headerValue: null })
  assert.equal(result.reason, REASONS.NO_SESSION)
})

test('observe mode records but never applies', () => {
  const result = run({ config: { mode: 'observe' } })
  assert.equal(result.action, ACTIONS.PASS)
  assert.equal(result.reason, REASONS.OBSERVE)
})

test('a detected competitor forces observe-only unless coexistence is allowed', () => {
  const guarded = run({ conflicts: [{ name: 'dsh-opencode-go' }] })
  assert.equal(guarded.reason, REASONS.COEXISTENCE_GUARD)
  const allowed = run({ conflicts: [{ name: 'dsh-opencode-go' }], config: { allowCoexistence: true } })
  assert.equal(allowed.action, ACTIONS.KEEP)
  assert.equal(allowed.reason, REASONS.WARM)
})

test('a foreign header is respected by default and overridden on request', () => {
  const respected = run({ headerValue: 'ses_third_party' })
  assert.equal(respected.reason, REASONS.FOREIGN_HEADER)
  const overridden = run({
    headerValue: 'ses_third_party',
    config: { foreignHeader: 'override' },
  })
  assert.equal(overridden.action, ACTIONS.KEEP)
})

test('the first request of a Session bootstraps a route', () => {
  const result = run({ session: null })
  assert.equal(result.action, ACTIONS.CREATE)
  assert.equal(result.reason, REASONS.BOOTSTRAP)
})

test('a warm cache keeps the current route', () => {
  const result = run({ headerValue: 'ses_current', session: session({ samples: [{ hitPct: 72 }] }) })
  assert.equal(result.action, ACTIONS.KEEP)
  assert.equal(result.reason, REASONS.WARM)
})

test('a cold cache rotates the route only after two cold turns', () => {
  const once = run({ headerValue: 'ses_current', session: session({ samples: [{ hitPct: 5 }], coldStreak: 1 }) })
  assert.equal(once.action, ACTIONS.KEEP)
  assert.equal(once.reason, REASONS.SETTLING)
  const twice = run({ headerValue: 'ses_current', session: session({ samples: [{ hitPct: 5 }], coldStreak: 2 }) })
  assert.equal(twice.action, ACTIONS.ROTATE)
  assert.equal(twice.reason, REASONS.CACHE_MISS)
})

test('a partially cached route counts as warm, not cold', () => {
  // Observed on the real gateway: a ~2k-token prompt on a 1024-token cache block
  // reports 47.9% even when the route is perfectly healthy.
  const result = run({
    headerValue: 'ses_current',
    session: session({ samples: [{ hitPct: 47.9, cacheReadTokens: 1024 }], coldStreak: 0 }),
  })
  assert.equal(result.action, ACTIONS.KEEP)
  assert.equal(result.reason, REASONS.WARM)
})

test('a session without a recorded streak falls back to the newest sample', () => {
  const result = run({ headerValue: 'ses_current', session: session({ samples: [{ hitPct: 5 }] }) })
  assert.equal(result.reason, REASONS.SETTLING)
})

test('an idle Session is treated as cold', () => {
  const result = run({
    headerValue: 'ses_current',
    session: session({ lastActivityAt: NOW - 3_600_001, samples: [{ hitPct: 99 }] }),
  })
  assert.equal(result.action, ACTIONS.ROTATE)
  assert.equal(result.reason, REASONS.IDLE)
})

test('rotation respects the minimum gap', () => {
  const result = run({
    headerValue: 'ses_current',
    session: session({ samples: [{ hitPct: 1 }], lastRotateAt: NOW - 1_000 }),
  })
  assert.equal(result.action, ACTIONS.KEEP)
  assert.equal(result.reason, REASONS.COOLDOWN)
})

test('repeated decisions inside the dedupe window do not rotate twice', () => {
  const result = run({
    headerValue: 'ses_current',
    session: session({ samples: [{ hitPct: 1 }], lastDecisionAt: NOW - 10 }),
  })
  assert.equal(result.action, ACTIONS.KEEP)
  assert.equal(result.reason, REASONS.DEDUPE)
})

test('header classification distinguishes the three accepted values', () => {
  assert.equal(classifyHeader(null, 'session-1', 'ses_a'), 'absent')
  assert.equal(classifyHeader('session-1', 'session-1', 'ses_a'), 'host-default')
  assert.equal(classifyHeader('ses_a', 'session-1', 'ses_a'), 'own')
  assert.equal(classifyHeader('ses_other', 'session-1', 'ses_a'), 'foreign')
})

test('lastHitPct reads the newest sample only', () => {
  assert.equal(lastHitPct([]), null)
  assert.equal(lastHitPct([{ hitPct: 10 }, { hitPct: 90 }]), 90)
  assert.equal(lastHitPct([{ hitPct: null }]), null)
})
