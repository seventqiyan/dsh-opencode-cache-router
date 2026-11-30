import assert from 'node:assert/strict'
import test from 'node:test'

import { aggregateReport, fetchReport, parseReportCsv } from '../lib/report.js'

const SAMPLE = [
  'day,user_type,user_id,user_name,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_micro_cents,cost_usd',
  '2026-11-29,member,acc_1,me@example.com,opencode-go,hungerg-free,92,1085359,56588,7240576,0,0,0,0.00',
  '2026-11-28,member,acc_1,me@example.com,opencode-go,deepseek-v4.1-flash,10,1000,200,400,0,0,15000,0.015',
].join('\n')

test('the console CSV is parsed with its real header', () => {
  const rows = parseReportCsv(SAMPLE)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].model, 'hungerg-free')
  assert.equal(rows[0].requests, 92)
  assert.equal(rows[0].cacheReadTokens, 7240576)
  assert.equal(rows[1].costUsd, 0.015)
  assert.equal(rows[1].day, '2026-11-28')
})

test('a CSV with a leading blank line or missing columns is tolerated', () => {
  const rows = parseReportCsv('\n' + SAMPLE + '\n2026-11-27,short,line')
  assert.equal(rows.length, 2)
  assert.deepEqual(parseReportCsv(''), [])
  assert.deepEqual(parseReportCsv('nonsense'), [])
})

test('aggregation rolls up days and models', () => {
  const summary = aggregateReport(parseReportCsv(SAMPLE))
  assert.equal(summary.requests, 102)
  assert.equal(summary.inputTokens, 1086359)
  assert.equal(summary.costUsd, 0.015)
  assert.equal(summary.byDay.length, 2)
  assert.equal(summary.byDay[0].day, '2026-11-28')
  assert.equal(summary.byModel[0].model, 'deepseek-v4.1-flash')
})

test('a failed export is reported, not thrown', async () => {
  const result = await fetchReport({
    url: 'http://127.0.0.1:1/export',
    range: '7d',
    key: 'k',
    fetchImpl: async () => {
      throw new Error('offline')
    },
  })
  assert.equal(result.error, 'offline')
  assert.deepEqual(result.rows, [])

  const denied = await fetchReport({
    url: 'http://127.0.0.1:1/export',
    range: '7d',
    key: 'k',
    fetchImpl: async () => ({ ok: false, status: 403, text: async () => '' }),
  })
  assert.equal(denied.status, 403)
})
