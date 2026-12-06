/**
 * Persistent account book + quota cache.
 *
 * Kept apart from the Session state so a corrupted quota cache can never take
 * the routing state with it. Same durability rules: synchronous load (the
 * selection happens inside a synchronous hook), debounced atomic writes,
 * damaged file moved aside.
 *
 * @module dsh-opencode-cache-router/account-state
 */

import { readFileSync, renameSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const VERSION = 1

/**
 * @param {object} options
 * @param {string} options.path
 * @param {readonly {id: string}[]} options.accounts - configured accounts.
 * @param {(message: string) => void} [options.warn]
 * @param {() => number} [options.now]
 * @returns {object} the store: `book`, `quota`, `state`, `flush`, `dispose`.
 */
export function createAccountState({ path, accounts, warn = () => {}, now = () => Date.now() }) {
  const data = { version: VERSION, book: { entries: {} }, quota: {}, activeId: null, history: {} }
  let timer = null
  let writing = null
  let disposed = false

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (parsed && parsed.version === VERSION && parsed.book && typeof parsed.book === 'object') {
      data.book = parsed.book
      data.quota = parsed.quota ?? {}
      data.activeId = typeof parsed.activeId === 'string' ? parsed.activeId : null
      data.history = parsed.history && typeof parsed.history === 'object' && !Array.isArray(parsed.history) ? parsed.history : {}
    } else {
      throw new Error('unexpected account state document')
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      try {
        renameSync(path, `${path}.corrupt-${Date.now()}`)
        warn(`account state was damaged; moved aside: ${path}`)
      } catch (moveError) {
        warn(`account state could not be moved aside: ${moveError?.message ?? moveError}`)
      }
    }
  }

  for (const account of accounts) {
    if (!data.book.entries[account.id]) {
      data.book.entries[account.id] = {
        exhaustedUntil: null,
        authUntil: null,
        rateUntil: null,
        quarantine: {},
        lastUsedAt: null,
        lastError: null,
      }
    }
  }

  function snapshot() {
    return JSON.stringify({ version: VERSION, book: data.book, quota: data.quota, activeId: data.activeId, history: data.history })
  }

  async function writeOnce() {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${now()}.tmp`
    await writeFile(tmp, snapshot(), 'utf8')
    await rename(tmp, path)
  }

  async function flushNow() {
    if (writing) await writing
    writing = (async () => {
      try {
        await writeOnce()
      } catch (error) {
        warn(`account state could not be written: ${error?.message ?? error}`)
      }
    })()
    try {
      await writing
    } finally {
      writing = null
    }
  }

  function schedule() {
    if (disposed) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void flushNow()
    }, 150)
    timer.unref?.()
  }

  return {
    book: data.book,
    quota: data.quota,
    /** Per-account usage snapshots, oldest first (see lib/trend.js). */
    history: data.history,
    /** Mutable scalar state shared with the Host (pinned account). */
    state: data,
    touch() {
      schedule()
    },
    async flush() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      await flushNow()
    },
    async dispose() {
      disposed = true
      await flushNow()
    },
  }
}
