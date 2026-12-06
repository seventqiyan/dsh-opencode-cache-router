import assert from 'node:assert/strict'
import test from 'node:test'

import { alertFor, appendUsagePoint, projectAll, projectWindow } from '../lib/trend.js'

const NOW = 1_800_000_000_000

test('appendUsagePoint keeps the newest points and fills missing windows', () => {
  let history = []
  for (let i = 0; i < 5; i += 1) {
    history = appendUsagePoint(history, { at: NOW + i * 60_000, rolling: i * 10, weekly: 5 }, 3)
  }
  assert.equal(history.length, 3)
  assert.equal(history.at(-1).rolling, 40)
  assert.equal(history.at(-1).monthly, null)
})

test('a rising window projects the moment it hits the cap', () => {
  const history = [
    { at: NOW - 3_600_000, rolling: 10 },
    { at: NOW - 1_800_000, rolling: 20 },
    { at: NOW, rolling: 30 },
  ]
  const projection = projectWindow(history, 'rolling', { now: NOW })
  assert.ok(projection)
  assert.equal(projection.pct, 30)
  assert.ok(projection.ratePerHour > 19 && projection.ratePerHour < 21)
  // 70 points left at ~20/h -> ~3.5h
  assert.ok(projection.etaMs > 3 * 3_600_000 && projection.etaMs < 4 * 3_600_000)
})

test('a flat or falling window has no ETA', () => {
  const flat = [{ at: NOW - 600_000, monthly: 40 }, { at: NOW, monthly: 40 }]
  assert.equal(projectWindow(flat, 'monthly', { now: NOW }).etaMs, null)
  const falling = [{ at: NOW - 600_000, weekly: 60 }, { at: NOW, weekly: 50 }]
  assert.equal(projectWindow(falling, 'weekly', { now: NOW }).etaMs, null)
})

test('one snapshot is not a trend, and stale points are ignored', () => {
  assert.equal(projectWindow([{ at: NOW, rolling: 5 }], 'rolling', { now: NOW }), null)
  const stale = [
    { at: NOW - 48 * 3_600_000, rolling: 5 },
    { at: NOW - 47 * 3_600_000, rolling: 50 },
  ]
  assert.equal(projectWindow(stale, 'rolling', { now: NOW }), null)
})

test('projectAll reports only windows with enough history', () => {
  const history = [
    { at: NOW - 3_600_000, rolling: 10, weekly: 10, monthly: 10 },
    { at: NOW, rolling: 20, weekly: 10, monthly: 10 },
  ]
  const all = projectAll(history, { now: NOW })
  assert.ok(all.rolling)
  assert.equal(all.weekly.etaMs, null)
  assert.equal(all.monthly.etaMs, null)
})

test('each window uses its own lookback: a 3h-old point is ignored for rolling', () => {
  const history = [
    { at: NOW - 3 * 3_600_000, rolling: 1 },
    { at: NOW - 3_600_000, rolling: 10 },
    { at: NOW, rolling: 20 },
  ]
  const projection = projectWindow(history, 'rolling', { now: NOW })
  assert.ok(projection)
  assert.equal(projection.samples, 2)
  // weekly still sees all three
  const weekly = [{ at: NOW - 3 * 3_600_000, weekly: 1 }, { at: NOW - 3_600_000, weekly: 10 }, { at: NOW, weekly: 20 }]
  assert.equal(projectWindow(weekly, 'weekly', { now: NOW }).samples, 3)
})

test('alertFor reports critical at 95% or when exhaustion is imminent', () => {
  const usage = { rolling: { pct: 20 }, weekly: { pct: 82 }, monthly: { pct: 50 } }
  const projection = { monthly: { etaMs: 30 * 60_000 } }
  const alert = alertFor(usage, projection)
  assert.equal(alert.level, 'crit')
  assert.equal(alert.window, 'monthly')
  assert.equal(alertFor({ rolling: { pct: 81 } }, {}).level, 'warn')
  assert.equal(alertFor({ rolling: { pct: 10 } }, {}), null)
})
