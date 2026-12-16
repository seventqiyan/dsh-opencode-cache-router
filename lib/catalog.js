/**
 * Model catalog: the gateway's own `/models` payload, cached and mapped both
 * ways — into the console (ids, limits, prices) and into the `llm-pi-ai`
 * provider entry (`settings.mutate`), which is what makes new models appear in
 * the model picker without a restart.
 *
 * @module dsh-opencode-cache-router/catalog
 */

const MAX_BYTES = 4 * 1024 * 1024

/**
 * The reasoning levels `llm-pi-ai` can express. Its Config schema accepts
 * `false`, `null`, or an object keyed by exactly these names, so a gateway
 * effort id outside this set cannot be written at all.
 */
const EFFORT_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/** Gateway effort ids that name a DSH level under a different spelling. */
const EFFORT_ALIASES = new Map([['none', 'off']])

/**
 * Map a gateway effort list onto the `reasoningEfforts` object.
 *
 * The object's value is the wire value dispatch sends for that level, and only
 * `off` may stay empty. A gateway id with no DSH level (`none` today) either
 * aliases onto one or is dropped: writing an unknown key makes the whole
 * settings mutation fail, which is how this file once broke the visibility
 * switch and the catalog sync.
 *
 * @param {readonly unknown[]} efforts - gateway effort ids, in gateway order.
 * @returns {Record<string, string | null> | null} the object, or null when no
 *   level survives and the field must be omitted.
 */
export function reasoningEffortsOf(efforts) {
  const levels = new Map()
  for (const effort of Array.isArray(efforts) ? efforts : []) {
    if (typeof effort !== 'string' || effort === '') continue
    const level = EFFORT_ALIASES.get(effort) ?? effort
    if (!EFFORT_LEVELS.has(level) || levels.has(level)) continue
    // `off` sends nothing; an aliased level keeps the gateway's own spelling.
    levels.set(level, level === 'off' && effort === 'off' ? null : effort)
  }
  return levels.size === 0 ? null : Object.fromEntries(levels)
}

function numberOrNull(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * @param {object} raw - one entry of `data[]`.
 * @returns {object | null} normalized model, or null when it is not a chat model.
 */
export function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' ? raw.id : null
  if (!id) return null
  const type = typeof raw.type === 'string' ? raw.type : 'chat'
  if (type !== 'chat') return null
  const modalities = Array.isArray(raw.modalities?.input) ? raw.modalities.input : []
  const input = ['text']
  if (modalities.some((entry) => typeof entry === 'string' && entry.startsWith('image'))) input.push('image')
  const efforts = Array.isArray(raw.capabilities?.reasoning?.effort)
    ? raw.capabilities.reasoning.effort.filter((entry) => typeof entry === 'string')
    : []
  const cost = raw.cost?.text ?? {}
  return {
    id,
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : id,
    family: typeof raw.canonical_id === 'string' ? raw.canonical_id.split('/')[0] : '',
    contextWindow: numberOrNull(raw.limit?.context),
    maxOutput: numberOrNull(raw.limit?.output),
    input,
    efforts,
    tools: raw.capabilities?.tools?.supported === true,
    cost: {
      input: numberOrNull(cost.input?.price),
      cacheRead: numberOrNull(cost.input?.cache?.read),
      output: numberOrNull(cost.output?.price),
    },
    updatedAt: typeof raw.last_updated === 'string' ? raw.last_updated : null,
  }
}

/** Keep only models that can actually serve a DSH tool-using chat call. */
export function usableModels(rawModels) {
  return (Array.isArray(rawModels) ? rawModels : [])
    .map(normalizeModel)
    .filter((model) => model && model.tools)
}

/**
 * Map catalog entries to the `llm-pi-ai` provider `models[]` shape.
 *
 * @param {readonly object[]} models - normalized models.
 * @returns {object[]} provider model entries.
 */
export function toProviderModels(models) {
  return models.map((model) => {
    const entry = { id: model.id, name: model.name }
    if (model.contextWindow) entry.contextWindow = model.contextWindow
    if (model.maxOutput) entry.maxTokens = model.maxOutput
    if (model.input.includes('image')) entry.input = ['text', 'image']
    if (model.efforts.length > 0) {
      // Only DSH's own level names are writable; anything else would make the
      // settings mutation fail the provider schema.
      const reasoningEfforts = reasoningEffortsOf(model.efforts)
      if (reasoningEfforts !== null) entry.reasoningEfforts = reasoningEfforts
    }
    entry.compat = { supportsUsageInStreaming: true }
    return entry
  })
}

/**
 * Read the catalog. ETag-aware: a 304 means the cached copy stays.
 *
 * @param {object} input
 * @param {string} input.baseURL
 * @param {string} [input.key] - optional; the official listing is anonymous.
 * @param {string | null} [input.etag]
 * @param {typeof fetch} [input.fetchImpl]
 * @returns {Promise<{status: number, notModified: boolean, etag: string|null,
 *   models: object[], error?: string}>}
 */
export async function fetchCatalog({ baseURL, key, etag = null, fetchImpl = fetch }) {
  try {
    const request = (withKey, useEtag) => {
      const headers = { accept: 'application/json' }
      if (withKey && key) headers.authorization = `Bearer ${key}`
      if (useEtag && etag) headers['if-none-match'] = etag
      return fetchImpl(`${baseURL}/models`, { headers, signal: AbortSignal.timeout(20_000) })
    }
    let response = await request(true, true)
    // The listing is public, so a credential the gateway rejects must not hide
    // the catalog: a rotated or expired account key would otherwise leave the
    // model list empty, including models released after the key was issued.
    if (key && (response.status === 401 || response.status === 403)) {
      response = await request(false, false)
    }
    if (response.status === 304) {
      return { status: 304, notModified: true, etag, models: [] }
    }
    if (!response.ok) {
      return { status: response.status, notModified: false, etag, models: [], error: `models HTTP ${response.status}` }
    }
    const text = await response.text()
    if (text.length > MAX_BYTES) {
      return { status: response.status, notModified: false, etag, models: [], error: 'models payload too large' }
    }
    const body = JSON.parse(text)
    return {
      status: response.status,
      notModified: false,
      etag: response.headers.get?.('etag') ?? null,
      models: usableModels(body?.data ?? body?.models ?? []),
    }
  } catch (error) {
    return {
      status: 0,
      notModified: false,
      etag,
      models: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
