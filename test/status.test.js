import assert from 'node:assert/strict'
import test from 'node:test'

import { normalizeConfig } from '../lib/config.js'
import { buildStatus, maskSession } from '../lib/status.js'

const NOW = 1_800_000_000_000

function statusWith(sessions) {
  return buildStatus({
    config: normalizeConfig(undefined),
    state: {
      sessions,
      stats: { requests: 3, rotations: 1, keeps: 2, creates: 0, passes: 5, byReason: { warm: 2 } },
    },
    conflicts: { checkedAt: NOW, packages: [{ name: 'dsh-opencode-go', version: '0.5.2', source: 'node_modules' }] },
    recent: [
      {
        at: NOW,
        provider: 'opencode-go',
        model: 'deepseek-v4',
        session: 'session-abc…9876',
        action: 'rotate',
        reason: 'cache-miss',
        applied: true,
        routeId: 'ses_aaa',
      },
    ],
    lastError: null,
    startedAt: NOW - 5_000,
    version: '0.1.0',
    now: () => NOW,
  })
}

test('maskSession keeps a recognisable prefix and suffix', () => {
  assert.equal(maskSession('session-4fcf350c-940d-4b16-97db-13be8cd603fd'), 'session-4fcf…03fd')
  assert.equal(maskSession('tiny'), 'tiny')
  assert.equal(maskSession(''), '')
})

test('the status document exposes counters, sessions and conflicts', () => {
  const status = statusWith({
    'session-aaaa': {
      routeId: 'ses_bbbb',
      lastActivityAt: NOW - 1_000,
      rotations: 1,
      samples: [{ at: NOW, hitPct: 82.5, ttftMs: 900, throughputTps: 40, inputTokens: 200, cacheReadTokens: 1_000, outputTokens: 60 }],
      lastDecision: { action: 'rotate', reason: 'cache-miss', at: NOW },
    },
  })
  assert.equal(status.ok, true)
  assert.equal(status.plugin.version, '0.1.0')
  assert.equal(status.stats.rotations, 1)
  assert.equal(status.sessions.length, 1)
  assert.equal(status.sessions[0].id, 'session-aaaa')
  assert.equal(status.sessions[0].lastHitPct, 82.5)
  assert.equal(status.sessions[0].samples[0].cacheReadTokens, 1000)
  assert.equal(status.conflicts.packages[0].name, 'dsh-opencode-go')
  assert.equal(status.recent.length, 1)
})

test('the status document never carries keys, prompts or raw Session ids', () => {
  const status = statusWith({
    'session-secret-value-1234': { routeId: 'ses_cccc', lastActivityAt: NOW, rotations: 0, samples: [] },
  })
  const text = JSON.stringify(status)
  assert.ok(!text.includes('session-secret-value-1234'))
  assert.ok(!/api[_-]?key/i.test(text))
  assert.ok(!/prompt|messages|content/i.test(text))
  assert.ok(!/bearer/i.test(text))
})

test('a competitor downgrades the effective mode to observe', () => {
  const status = statusWith({})
  assert.equal(status.mode, 'enabled')
  assert.equal(status.effectiveMode, 'observe')
})
