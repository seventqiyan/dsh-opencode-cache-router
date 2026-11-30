/**
 * Measurement helpers shared by the Host wrapper: routing-id minting, streaming
 * timing, and usage math.
 *
 * Hit ratio follows the convention the other OpenCode routing plugins use:
 * `cacheReadTokens / (inputTokens + cacheReadTokens)`, so a provider that folds
 * cached tokens into `inputTokens` and one that reports them separately both
 * produce a comparable percentage.
 *
 * @module dsh-opencode-cache-router/metrics
 */

import { randomBytes } from 'node:crypto'

/** Stream chunk types that count as "the model produced something". */
const CONTENT_CHUNK_TYPES = new Set([
  'text-delta',
  'reasoning-delta',
  'tool-call-delta',
  'block-end',
])

/**
 * Mint one routing id: the `ses_` prefix the OpenCode relay expects, then 24
 * lowercase hex characters.
 *
 * @param {() => Buffer} [bytes] - injectable entropy source for tests.
 * @returns {string} a fresh routing id.
 */
export function newRouteId(bytes = () => randomBytes(12)) {
  return `ses_${bytes().toString('hex').slice(0, 24)}`
}

/**
 * @param {number} inputTokens - prompt tokens billed by the provider.
 * @param {number} cacheReadTokens - tokens served from the prompt cache.
 * @returns {number | null} hit ratio in percent, or null when not computable.
 */
export function hitPctOf(inputTokens, cacheReadTokens) {
  const input = Number.isFinite(inputTokens) ? inputTokens : 0
  const cache = Number.isFinite(cacheReadTokens) ? cacheReadTokens : 0
  const total = input + cache
  if (total <= 0) return null
  return Math.round((cache / total) * 10_000) / 100
}

/**
 * Create one request meter. Feed it every chunk; read it once at the end.
 *
 * @param {number} startedAt - epoch milliseconds when the dispatch began.
 * @returns {{observe: (chunk: unknown, at?: number) => void, result: (endedAt?: number) => object}} meter.
 */
export function createMeter(startedAt) {
  let firstContentAt = null
  let lastAt = startedAt
  let usage = null
  return {
    observe(chunk, at = Date.now()) {
      lastAt = at
      if (!chunk || typeof chunk !== 'object') return
      if (chunk.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
        usage = chunk.usage
        return
      }
      if (firstContentAt === null && CONTENT_CHUNK_TYPES.has(chunk.type)) firstContentAt = at
    },
    /**
     * @param {number} [endedAt] - epoch milliseconds when the stream settled.
     * @returns {{ttftMs: number | null, elapsedMs: number, inputTokens: number,
     *   outputTokens: number, cacheReadTokens: number, hitPct: number | null,
     *   throughputTps: number | null, measured: boolean}} one sample.
     */
    result(endedAt = lastAt) {
      const inputTokens = Number(usage?.inputTokens) || 0
      const outputTokens = Number(usage?.outputTokens) || 0
      const cacheReadTokens = Number(usage?.cacheReadTokens) || 0
      const elapsedMs = Math.max(0, endedAt - startedAt)
      const decodeMs = firstContentAt === null ? elapsedMs : Math.max(1, endedAt - firstContentAt)
      return {
        ttftMs: firstContentAt === null ? null : Math.max(0, firstContentAt - startedAt),
        elapsedMs,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        hitPct: hitPctOf(inputTokens, cacheReadTokens),
        throughputTps: outputTokens > 0 ? Math.round((outputTokens / decodeMs) * 1000 * 10) / 10 : null,
        measured: usage !== null,
      }
    },
  }
}
