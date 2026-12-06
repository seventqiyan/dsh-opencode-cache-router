/**
 * Cost accounting from live measurements.
 *
 * Prices come from the gateway's own catalog (`cost.text.*`, USD per million
 * tokens). Every streamed call already records input / cache-read / output
 * tokens, so the console can show what the last turns actually cost instead of
 * a stale estimate.
 *
 * @module dsh-opencode-cache-router/cost
 */

const MILLION = 1_000_000

/** @returns {{input: number, cacheRead: number, output: number}} per-million prices. */
export function priceOf(models, modelId) {
  const list = Array.isArray(models) ? models : []
  const model = list.find((entry) => entry?.id === modelId)
  const cost = model?.cost ?? {}
  const price = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)
  return { input: price(cost.input), cacheRead: price(cost.cacheRead), output: price(cost.output) }
}

/**
 * USD for one measured call.
 *
 * @param {{input: number, cacheRead: number, output: number}} price
 * @param {{inputTokens?: number, cacheReadTokens?: number, outputTokens?: number}} usage
 * @returns {number}
 */
export function estimateCost(price, usage) {
  const inputTokens = Number(usage?.inputTokens) || 0
  const cacheReadTokens = Number(usage?.cacheReadTokens) || 0
  const outputTokens = Number(usage?.outputTokens) || 0
  const total = inputTokens + cacheReadTokens
  const value = (inputTokens / MILLION) * price.input
    + (cacheReadTokens / MILLION) * (price.cacheRead || price.input)
    + (outputTokens / MILLION) * price.output
  return Number.isFinite(value) ? value : 0
}

/**
 * Roll the stored sessions up per model.
 *
 * @param {Record<string, object>} sessions - stored session records.
 * @param {readonly object[]} models - catalog models.
 * @returns {{tokens: {input: number, cacheRead: number, output: number},
 *   costUsd: number, byModel: object[], samples: number}}
 */
export function summarizeUsage(sessions, models) {
  const byModel = new Map()
  let input = 0
  let cacheRead = 0
  let output = 0
  let costUsd = 0
  let samples = 0

  for (const record of Object.values(sessions ?? {})) {
    for (const sample of record?.samples ?? []) {
      if (!sample || typeof sample !== 'object') continue
      const modelId = typeof sample.model === 'string' ? sample.model : 'unknown'
      const price = priceOf(models, modelId)
      const cost = estimateCost(price, sample)
      const entry = byModel.get(modelId) ?? { model: modelId, calls: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, costUsd: 0 }
      entry.calls += 1
      entry.inputTokens += Number(sample.inputTokens) || 0
      entry.cacheReadTokens += Number(sample.cacheReadTokens) || 0
      entry.outputTokens += Number(sample.outputTokens) || 0
      entry.costUsd += cost
      byModel.set(modelId, entry)
      input += Number(sample.inputTokens) || 0
      cacheRead += Number(sample.cacheReadTokens) || 0
      output += Number(sample.outputTokens) || 0
      costUsd += cost
      samples += 1
    }
  }

  return {
    tokens: { input, cacheRead, output, total: input + cacheRead + output },
    costUsd,
    byModel: [...byModel.values()].sort((a, b) => b.costUsd - a.costUsd),
    samples,
  }
}
