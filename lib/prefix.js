/**
 * Prompt-prefix fingerprint.
 *
 * Everything that unwarms a cache — a rewritten system prompt, a compaction
 * that drops history — shows up here before the request is sent. When the
 * prefix changes, the next turn is going to cold-fill whatever route it uses,
 * so rotating the routing id costs nothing and resets the "this route went
 * cold" streak honestly.
 *
 * This is the billion-context fold signal without depending on billion-context:
 * the prefix is visible in `llm/stream` options, so no external ledger is read.
 *
 * @module dsh-opencode-cache-router/prefix
 */

import { createHash } from 'node:crypto'

function hash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

function firstUserText(messages) {
  for (const message of messages ?? []) {
    if (!message || message.role !== 'user') continue
    const content = message.content
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      const text = content.filter((part) => part?.type === 'text').map((part) => part.text ?? '').join('')
      if (text !== '') return text
    }
  }
  return ''
}

/**
 * @param {{system?: string, messages?: readonly object[]}} options - the call's prompt.
 * @returns {{system: string, count: number, head: string, tail: string} | null}
 */
export function fingerprint(options) {
  if (!options || typeof options !== 'object') return null
  const messages = Array.isArray(options.messages) ? options.messages : []
  const system = typeof options.system === 'string' ? options.system : ''
  const roles = messages.map((message) => (typeof message?.role === 'string' ? message.role[0] : '?')).join('')
  return {
    system: hash(system),
    count: messages.length,
    head: hash(firstUserText(messages)),
    tail: hash(roles.slice(-8)),
  }
}

/**
 * Describe how a new prompt differs from the last one seen for the Session.
 *
 * @param {object | null} previous - stored fingerprint.
 * @param {object | null} next - fingerprint of this request.
 * @returns {null | {kind: string, rotate: boolean}} null when nothing relevant changed.
 */
export function prefixChange(previous, next) {
  if (!previous || !next) return null
  if (previous.system !== next.system) return { kind: 'system-rewrite', rotate: true }
  if (next.count < previous.count) return { kind: 'compacted', rotate: true }
  if (previous.head !== next.head) return { kind: 'history-rewritten', rotate: true }
  if (previous.count !== next.count) return { kind: 'extended', rotate: false }
  return null
}
