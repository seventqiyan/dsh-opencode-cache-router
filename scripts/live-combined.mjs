#!/usr/bin/env node
/**
 * Combined live acceptance: real accounts, real quota, real prompt cache.
 *
 * Drives the installed plugin's own routing core (`createRouter`) against the
 * real OpenCode Go gateway: the account is chosen from live quota, the routing
 * id is decided by `handleHeaders`, and the gateway's own usage block feeds the
 * measurement path. No Host UI is involved, so a failure here is a failure of
 * the plugin logic, not of a mock.
 *
 *   node scripts/live-combined.mjs --key-file ./keys.txt
 *
 * The key file is a plain text file listing the two account keys, one per line
 * (or any text containing exactly two key-shaped tokens). Keep it out of the
 * repository: it is gitignored by name.
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { HEADER, createRouter } from '../index.js'
import { normalizeConfig } from '../lib/config.js'
import { createState } from '../lib/state.js'
import { fetchUsage } from '../lib/usage.js'

const BASE = 'https://opencode.ai/inference/go/v1'
// The gateway's OpenAI-compatible endpoint drops the `/v1` segment and prefixes
// `/openai/v1` instead (same rule the provider catalogue uses).
const CHAT = `${BASE.replace(/\/v1$/, '')}/openai/v1/chat/completions`
const PROVIDER = 'opencode-go'
const MODEL = 'deepseek-v4.1-flash'

const ACCOUNTS = [
  { id: 'main', label: '主账号', keyRef: 'OPENCODE_API_KEY_1', plan: 'go' },
  { id: 'backup', label: '备用账号', keyRef: 'OPENCODE_API_KEY_2', plan: 'go' },
]

function parseArgs(argv) {
  const args = { json: false }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--key-file') args.keyFile = argv[(index += 1)]
    else if (argv[index] === '--json') args.json = true
  }
  return args
}

async function loadKeys(path) {
  const raw = await readFile(path, 'utf8')
  const keys = [...raw.matchAll(/[A-Za-z0-9_-]{16,}/g)].map((match) => match[0])
  if (keys.length < 2) throw new Error('the key file must list two keys')
  return keys.slice(0, 2)
}

const system = 'Cache routing acceptance probe: keep this paragraph byte-identical across rounds so the upstream prefix cache can match it. '.repeat(48)
const userA = 'Round one question: reply with the single word ok.'
const userB = 'Round two question: reply with the single word ok.'

function messagesFor(round) {
  if (round === 1) return [{ role: 'system', content: system }, { role: 'user', content: userA }]
  return [
    { role: 'system', content: system },
    { role: 'user', content: userA },
    { role: 'assistant', content: 'ok' },
    { role: 'user', content: userB },
  ]
}

async function streamOnce({ key, messages, routeId }) {
  const started = Date.now()
  const response = await fetch(CHAT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: `Bearer ${key}`,
      [HEADER]: routeId,
    },
    body: JSON.stringify({ model: MODEL, messages, stream: true, stream_options: { include_usage: true }, max_tokens: 16, temperature: 0 }),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    const error = new Error(`HTTP ${response.status} for ${CHAT} (route=${routeId}, keyLen=${key?.length ?? 0}, messages=${messages.length}): ${text.slice(0, 200)}`)
    error.status = response.status
    throw error
  }
  let usage = null
  let firstContentAt = null
  let buffered = ''
  const decoder = new TextDecoder()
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
      if (typeof parsed.choices?.[0]?.delta?.content === 'string' && firstContentAt === null) {
        firstContentAt = Date.now()
      }
    }
  }
  const endedAt = Date.now()
  return {
    startedAt: started,
    endedAt,
    firstContentAt,
    inputTokens: usage?.prompt_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
    cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const [key1, key2] = await loadKeys(args.keyFile ?? process.env.OPENCODE_API_KEY_FILE)
  const vault = { OPENCODE_API_KEY_1: key1, OPENCODE_API_KEY_2: key2, OPENCODE_API_KEY: null }
  const credentials = {
    async resolve(ref) {
      return vault[ref] ? { value: vault[ref], source: 'acceptance' } : undefined
    },
    async set(ref, value) {
      vault[ref] = value
    },
  }

  const dir = await mkdtemp(join(tmpdir(), 'cache-router-combined-'))
  const store = createState({ path: join(dir, 'state.json'), maxSessions: 20 })
  const config = normalizeConfig({
    accounts: ACCOUNTS,
    providerId: PROVIDER,
    decisionDedupeMs: 0,
    minRotationGapMs: 0,
    cacheTtlMs: 0,
  })
  const router = createRouter({ config, store, credentials, usageFetcher: fetchUsage })

  try {
    await router.refreshUsage(null)
    await router.refreshCatalog()
    const selection = await router.ensureActive()
    const sessionId = `session-combined-${Date.now()}`
    const rounds = []

    for (let round = 1; round <= 4; round += 1) {
      const options = { provider: PROVIDER, model: MODEL, sessionId, messages: messagesFor(round) }
      const next = async function* () {
        const headers = new Headers({ [HEADER]: sessionId })
        router.handleHeaders(options, headers)
        const routeId = headers.get(HEADER)
        const key = vault.OPENCODE_API_KEY
        const result = await streamOnce({ key, messages: options.messages, routeId })
        const hitPct = result.inputTokens + result.cacheReadTokens > 0
          ? Math.round((result.cacheReadTokens / (result.inputTokens + result.cacheReadTokens)) * 10_000) / 100
          : null
        rounds.push({
          round,
          account: router.getActiveId(),
          routeId,
          hitPct,
          cacheReadTokens: result.cacheReadTokens,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          ttftMs: result.firstContentAt === null ? null : result.firstContentAt - result.startedAt,
        })
        if (result.firstContentAt !== null) yield { type: 'text-delta', index: 0, text: 'ok' }
        yield {
          type: 'usage',
          usage: {
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            cacheReadTokens: result.cacheReadTokens,
          },
        }
      }
      for await (const chunk of router.handleStream(options, next)) void chunk
    }

    const status = router.status()
    const first = rounds[0]
    const second = rounds[1]
    const allSameRoute = rounds.every((round) => round.routeId === first.routeId)
    // `handleStream` measures each round internally, so the settled turns must
    // come back as warm decisions rather than silently staying in bootstrap.
    const warmRounds = status.recent.filter((entry) => entry.reason === 'warm').length
    const checks = [
      { name: 'the least-pressured account carries the traffic', ok: first.account === 'main' && selection?.accountId === 'main' },
      { name: 'live quota is read for both accounts', ok: status.accounts.every((account) => typeof account.usage?.monthly?.pct === 'number') },
      { name: 'round 2 reads the prompt cache', ok: second.cacheReadTokens > 0 },
      { name: 'the routing id stays warm across rounds', ok: allSameRoute },
      { name: 'the settled rounds are judged warm', ok: warmRounds >= 2 },
      { name: 'no rotation happened while the cache was warm', ok: rounds.slice(1).every((round) => (status.stats.rotations ?? 0) === 0) },
      { name: 'estimated cost is accumulated', ok: status.cost?.costUsd > 0 },
      { name: 'the backup account is not burned', ok: status.accounts.find((account) => account.id === 'backup')?.state === 'ready' },
    ]

    const summary = {
      ok: checks.every((check) => check.ok),
      accounts: status.accounts.map((account) => ({ id: account.id, state: account.state, monthly: account.usage?.monthly?.pct ?? null })),
      active: status.activeAccount,
      rounds,
      recent: status.recent.slice(0, 6),
      cost: status.cost,
      checks,
    }

    if (args.json) console.log(JSON.stringify(summary, null, 2))
    else {
      for (const round of rounds) {
        console.log(`round-${round.round}: account=${round.account} route=${round.routeId} hit=${round.hitPct ?? 'n/a'}% cacheRead=${round.cacheReadTokens} input=${round.inputTokens} ttft=${round.ttftMs ?? 'n/a'}ms`)
      }
      console.log(`active=${status.activeAccount} cost=$${(status.cost?.costUsd ?? 0).toFixed(5)}`)
      for (const check of checks) console.log(`  ${check.ok ? 'PASS' : 'FAIL'}  ${check.name}`)
      console.log(summary.ok ? 'ACCEPTANCE PASS' : 'ACCEPTANCE FAIL')
    }
    process.exitCode = summary.ok ? 0 : 1
  } finally {
    await store.dispose()
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(`live-combined failed: ${error?.stack ?? error}`)
  process.exitCode = 1
})
