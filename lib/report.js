/**
 * Official usage export.
 *
 * Verified against the live console API: the subscription API key is accepted
 * as a Bearer token, and the CSV carries the authoritative per-day,
 * per-model numbers (requests, tokens, cache reads and the settled cost):
 *
 *   day,user_type,user_id,user_name,provider,model,requests,input_tokens,
 *   output_tokens,cache_read_tokens,cache_write_5m_tokens,
 *   cache_write_1h_tokens,cost_micro_cents,cost_usd
 *
 * @module dsh-opencode-cache-router/report
 */

const COLUMNS = [
  'day', 'user_type', 'user_id', 'user_name', 'provider', 'model', 'requests',
  'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_5m_tokens',
  'cache_write_1h_tokens', 'cost_micro_cents', 'cost_usd',
]

function number(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * @param {string} text - raw CSV.
 * @returns {{day: string, provider: string, model: string, requests: number,
 *   inputTokens: number, outputTokens: number, cacheReadTokens: number,
 *   costUsd: number}[]} one row per day/model.
 */
export function parseReportCsv(text) {
  if (typeof text !== 'string' || text.trim() === '') return []
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  if (lines.length === 0) return []
  const header = lines[0].split(',').map((cell) => cell.trim().toLowerCase())
  const index = {}
  for (const name of COLUMNS) index[name] = header.indexOf(name)
  const rows = []
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    if (cells.length < header.length) continue
    const day = index.day >= 0 ? cells[index.day] : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    rows.push({
      day,
      provider: index.provider >= 0 ? cells[index.provider] : '',
      model: index.model >= 0 ? cells[index.model] : '',
      requests: number(cells[index.requests]),
      inputTokens: number(cells[index.input_tokens]),
      outputTokens: number(cells[index.output_tokens]),
      cacheReadTokens: number(cells[index.cache_read_tokens]),
      costUsd: number(cells[index.cost_usd]),
    })
  }
  return rows
}

/**
 * Roll rows up into the totals the console shows.
 *
 * @param {readonly object[]} rows
 * @returns {{requests: number, inputTokens: number, outputTokens: number,
 *   cacheReadTokens: number, costUsd: number, byDay: object[], byModel: object[]}}
 */
export function aggregateReport(rows) {
  const days = new Map()
  const models = new Map()
  const total = { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }

  for (const row of rows ?? []) {
    const day = days.get(row.day) ?? { day: row.day, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }
    const model = models.get(row.model) ?? { model: row.model, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 }
    for (const target of [day, model, total]) {
      target.requests += row.requests ?? 0
      target.inputTokens += row.inputTokens ?? 0
      target.outputTokens += row.outputTokens ?? 0
      target.cacheReadTokens += row.cacheReadTokens ?? 0
      target.costUsd += row.costUsd ?? 0
    }
    days.set(row.day, day)
    models.set(row.model, model)
  }

  return {
    ...total,
    byDay: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byModel: [...models.values()].sort((a, b) => b.costUsd - a.costUsd).slice(0, 12),
  }
}

/**
 * Read one account's export.
 *
 * @param {object} input
 * @param {string} input.url - export endpoint, without the range.
 * @param {string} input.range - `7d`, `30d` or `90d`.
 * @param {string} input.key - account API key.
 * @param {typeof fetch} [input.fetchImpl]
 * @returns {Promise<{rows: object[], error?: string, status?: number}>}
 */
export async function fetchReport({ url, range, key, fetchImpl = fetch }) {
  try {
    const response = await fetchImpl(`${url}?range=${encodeURIComponent(range)}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'text/csv' },
      signal: AbortSignal.timeout(25_000),
    })
    if (!response.ok) return { rows: [], status: response.status, error: `export HTTP ${response.status}` }
    const text = await response.text()
    return { rows: parseReportCsv(text), status: response.status }
  } catch (error) {
    return { rows: [], error: error instanceof Error ? error.message : String(error) }
  }
}
