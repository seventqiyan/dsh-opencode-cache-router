#!/usr/bin/env node
/**
 * End-to-end acceptance for dsh-opencode-cache-router.
 *
 * Two modes:
 * - `--mock` starts a local fake OpenCode Go gateway and runs the whole flow
 *   offline, so the script itself is verifiable without a subscription.
 * - default talks to the real gateway: it must be given an API key and it
 *   sends three real requests with an identical long prefix, then reports the
 *   upstream `cacheReadTokens` per round and the router's decisions.
 *
 * The script drives the real plugin code (`createRouter`) rather than
 * re-implementing the decision, so a failure here is a failure of the plugin.
 */

import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { HEADER, createRouter } from '../index.js'
import { normalizeConfig } from '../lib/config.js'
import { createState } from '../lib/state.js'

const PROVIDER = 'opencode-go'
const DEFAULT_BASE_URL = 'https://opencode.ai/inference/go/v1'

function parseArgs(argv) {
  const args = { mock: false, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--mock') args.mock = true
    else if (token === '--json') args.json = true
    else if (token === '--key-file') args.keyFile = argv[(index += 1)]
    else if (token === '--base-url') args.baseUrl = argv[(index += 1)]
    else if (token === '--model') args.model = argv[(index += 1)]
    else if (token === '--key') args.key = argv[(index += 1)]
    else if (token === '--key-line') args.keyLine = Number(argv[(index += 1)])
  }
  return args
}

function log(args, ...parts) {
  if (!args.json) console.log(...parts)
}

async function resolveKey(args) {
  if (typeof args.key === 'string' && args.key.trim() !== '') return args.key.trim()
  if (typeof process.env.OPENCODE_API_KEY === 'string' && process.env.OPENCODE_API_KEY.trim() !== '') {
    return process.env.OPENCODE_API_KEY.trim()
  }
  const file = args.keyFile ?? process.env.OPENCODE_API_KEY_FILE
  if (typeof file !== 'string' || file === '') return null
  const raw = (await readFile(file, 'utf8')).trim()
  if (raw === '') return null
  if (raw.startsWith('{')) {
    const parsed = JSON.parse(raw)
    const value = parsed.apiKey ?? parsed.key ?? parsed.OPENCODE_API_KEY
    return typeof value === 'string' && value !== '' ? value : null
  }
  if (/^[A-Za-z0-9_.-]+$/.test(raw)) return raw
  const envLine = /OPENCODE_API_KEY\s*=\s*(.+)/.exec(raw)
  if (envLine) return envLine[1].trim().replace(/^["']|["']$/g, '')
  // Free-form notes file: take the first key-shaped token, preferring the line
  // that mentions the first key when several accounts are listed.
  const candidates = raw
    .split(/\r?\n/)
    .flatMap((line) => [...line.matchAll(/[A-Za-z0-9_-]{16,}/g)].map((match) => ({ line, token: match[0] })))
    .filter((candidate) => /^[A-Za-z0-9_-]{16,}$/.test(candidate.token))
  if (candidates.length === 0) return null
  if (typeof args.keyLine === 'number' && candidates[args.keyLine - 1]) return candidates[args.keyLine - 1].token
  const first = candidates.find((candidate) => /(?:^|[^0-9])1(?:\D|$)/.test(candidate.line))
  return (first ?? candidates[0]).token
}

function chatUrlFor(baseUrl) {
  const trimmed = baseUrl.replace(/\/+$/, '')
  return trimmed.endsWith('/v1')
    ? `${trimmed.slice(0, -3)}/openai/v1/chat/completions`
    : `${trimmed}/openai/v1/chat/completions`
}

function modelsUrlFor(baseUrl) {
  return `${baseUrl.replace(/\/+$/, '')}/models`
}

/** Build a long, byte-stable prefix so a prompt cache has something to hit. */
function longSystemPrompt() {
  const line = 'Cache routing acceptance probe: keep this paragraph byte-identical across rounds so the upstream prefix cache can match it. '
  return line.repeat(48)
}

async function pickModel({ baseUrl, key, explicit }) {
  if (typeof explicit === 'string' && explicit !== '') return explicit
  try {
    const response = await fetch(modelsUrlFor(baseUrl), {
      headers: key ? { authorization: `Bearer ${key}`, accept: 'application/json' } : { accept: 'application/json' },
    })
    if (!response.ok) return null
    const body = await response.json()
    const ids = (Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : [])
      .map((item) => (typeof item === 'string' ? item : item?.id))
      .filter((id) => typeof id === 'string')
    return ids.find((id) => /glm|deepseek|kimi|qwen/i.test(id)) ?? ids[0] ?? null
  } catch {
    return null
  }
}

async function fetchWithRetry(url, init, attempts = 3) {
  let lastError = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fetch(url, init)
    } catch (error) {
      lastError = error
      const cause = error?.cause?.message ? ` (${error.cause.message})` : ''
      if (attempt === attempts - 1) throw new Error(`${error?.message ?? error}${cause}`)
      await new Promise((resolve) => setTimeout(resolve, 700 * 2 ** attempt))
    }
  }
  throw lastError
}

async function streamChat({ url, key, model, messages, routeId, signal }) {
  const started = Date.now()
  const response = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: `Bearer ${key}`,
      [HEADER]: routeId,
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 24,
      temperature: 0,
    }),
    signal,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`HTTP ${response.status}: ${detail.slice(0, 300)}`)
  }

  let firstTokenAt = null
  let usage = null
  let text = ''
  const decoder = new TextDecoder()
  let buffered = ''
  for await (const chunk of response.body) {
    buffered += decoder.decode(chunk, { stream: true })
    const lines = buffered.split('\n')
    buffered = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      let parsed
      try {
        parsed = JSON.parse(payload)
      } catch {
        continue
      }
      if (parsed.usage) usage = parsed.usage
      const choice = parsed.choices?.[0]
      const delta = choice?.delta?.content
      if (typeof delta === 'string' && delta !== '') {
        if (firstTokenAt === null) firstTokenAt = Date.now()
        text += delta
      }
    }
  }
  const endedAt = Date.now()
  return {
    startedAt: started,
    endedAt,
    firstTokenAt,
    text,
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? usage?.cache_read_input_tokens ?? 0,
  }
}

async function startMockGateway() {
  const seen = new Set()
  const server = createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'mock-chat-model' }] }))
      return
    }
    if (req.url === '/openai/v1/chat/completions') {
      const route = req.headers[HEADER] ?? 'none'
      const warm = seen.has(route)
      seen.add(route)
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'x-echo-session': String(route),
      })
      const chunk = (value) => `data: ${JSON.stringify(value)}\n\n`
      res.write(chunk({ choices: [{ delta: { content: 'ok' } }] }))
      res.write(chunk({
        choices: [{ delta: {}, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: warm ? 200 : 2_600,
          completion_tokens: 2,
          prompt_tokens_details: { cached_tokens: warm ? 2_400 : 0 },
        },
      }))
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const mock = args.mock ? await startMockGateway() : null
  const baseUrl = args.baseUrl ?? mock?.baseUrl ?? DEFAULT_BASE_URL
  const key = mock ? 'mock-key' : await resolveKey(args)
  const stateDir = await mkdtemp(join(tmpdir(), 'cache-router-live-'))
  const sessionId = `session-live-acceptance-${Date.now()}`
  const store = createState({ path: join(stateDir, 'state.json'), maxSessions: 10 })
  const router = createRouter({
    config: normalizeConfig({ providers: [PROVIDER], decisionDedupeMs: 0, minRotationGapMs: 0 }),
    store,
  })

  try {
    if (!key) {
      throw new Error('no API key: pass --key-file <path>, --key <value>, or set OPENCODE_API_KEY')
    }
    const model = await pickModel({ baseUrl, key, explicit: args.model })
    if (!model) throw new Error('could not resolve a chat model; pass --model <id>')
    const url = chatUrlFor(baseUrl)
    log(args, `endpoint ${url}`)
    log(args, `model    ${model}`)
    log(args, `key      ${key === 'mock-key' ? 'mock' : `${key.slice(0, 4)}…(${key.length} chars)`}`)

    const system = longSystemPrompt()
    const userA = 'Round one question: reply with the single word ok.'
    const userB = 'Round two question: reply with the single word ok.'
    const rounds = []
    const decisions = []

    const plan = [
      { label: 'round-1', messages: [{ role: 'system', content: system }, { role: 'user', content: userA }] },
      { label: 'round-2', messages: [{ role: 'system', content: system }, { role: 'user', content: userA }, { role: 'assistant', content: 'ok' }, { role: 'user', content: userB }] },
      { label: 'round-3', messages: [{ role: 'system', content: system }, { role: 'user', content: userA }, { role: 'assistant', content: 'ok' }, { role: 'user', content: userB }] },
      { label: 'round-4', messages: [{ role: 'system', content: system }, { role: 'user', content: userA }, { role: 'assistant', content: 'ok' }, { role: 'user', content: userB }] },
    ]

    for (const step of plan) {
      const headers = new Headers({ [HEADER]: sessionId })
      const entry = router.handleHeaders({ provider: PROVIDER, model, sessionId }, headers)
      const routeId = headers.get(HEADER)
      decisions.push({ round: step.label, action: entry.action, reason: entry.reason, routeId })
      const result = await streamChat({ url, key, model, messages: step.messages, routeId })
      const hitPct = result.cacheReadTokens + result.inputTokens > 0
        ? Math.round((result.cacheReadTokens / (result.inputTokens + result.cacheReadTokens)) * 10_000) / 100
        : null
      const ttftMs = result.firstTokenAt === null ? null : result.firstTokenAt - result.startedAt
      const decodeMs = Math.max(1, result.endedAt - (result.firstTokenAt ?? result.startedAt))
      const throughputTps = result.outputTokens > 0 ? Math.round((result.outputTokens / decodeMs) * 1000 * 10) / 10 : null
      // `recordSample` keys samples by the account-scoped session key and drops
      // any sample that is not marked measured. This script runs without an
      // account pool, so the bare Session id is that key.
      const recorded = router.recordSample({
        sessionKey: sessionId,
        provider: PROVIDER,
        model,
        sample: {
          measured: true,
          hitPct,
          ttftMs,
          throughputTps,
          inputTokens: result.inputTokens,
          cacheReadTokens: result.cacheReadTokens,
          outputTokens: result.outputTokens,
        },
      })
      if (recorded === null) {
        throw new Error(`${step.label}: recordSample dropped the sample, so the next turn cannot be judged`)
      }
      rounds.push({
        round: step.label,
        routeId,
        inputTokens: result.inputTokens,
        cacheReadTokens: result.cacheReadTokens,
        outputTokens: result.outputTokens,
        hitPct,
        ttftMs,
        throughputTps,
        reply: result.text.slice(0, 40),
      })
      log(args, `${step.label}: route=${routeId} hit=${hitPct ?? 'n/a'}% cacheRead=${result.cacheReadTokens} input=${result.inputTokens} ttft=${ttftMs ?? 'n/a'}ms`)
    }

    const [first, second, third, fourth] = rounds
    const decisionsTail = decisions.slice(1)
    const sameRoute = decisionsTail.every((decision) => decision.routeId === second.routeId)
    const warmRound = decisions.at(-1)
    const checks = [
      { name: 'round-2 reads from the prompt cache', ok: second.cacheReadTokens > 0 },
      { name: 'round-2 hit ratio is not below round-1', ok: (second.hitPct ?? 0) >= (first.hitPct ?? 0) },
      { name: 'the prefill turn did not trigger a rotation', ok: decisions[1].action === 'keep' },
      { name: 'rounds 2-4 reuse the same routing id', ok: sameRoute },
      { name: 'the last round is judged warm, not rotated', ok: warmRound.action === 'keep' && warmRound.reason === 'warm' },
      { name: 'the last round beats the prefill round on hit ratio', ok: (fourth.hitPct ?? 0) > (first.hitPct ?? 0) },
    ]

    const summary = {
      ok: checks.every((check) => check.ok),
      baseUrl,
      model,
      session: sessionId,
      rounds,
      decisions,
      checks,
      stats: router.status().stats,
    }

    if (args.json) console.log(JSON.stringify(summary, null, 2))
    else {
      console.log('')
      console.log('decisions')
      for (const decision of decisions) console.log(`  ${decision.round}: ${decision.action} (${decision.reason}) → ${decision.routeId}`)
      console.log('checks')
      for (const check of checks) console.log(`  ${check.ok ? 'PASS' : 'FAIL'}  ${check.name}`)
      console.log('')
      console.log(summary.ok ? 'ACCEPTANCE PASS' : 'ACCEPTANCE FAIL')
    }
    process.exitCode = summary.ok ? 0 : 1
  } finally {
    await store.dispose()
    await rm(stateDir, { recursive: true, force: true })
    if (mock) await mock.close()
  }
}

main().catch((error) => {
  console.error(`live-check failed: ${error?.stack ?? error}`)
  process.exitCode = 1
})
