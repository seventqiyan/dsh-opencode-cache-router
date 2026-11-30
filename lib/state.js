/**
 * Session routing state: one record per Session id, persisted as a single JSON
 * document so a restart keeps the routing id that is already warm upstream.
 *
 * The load is synchronous because the header hook itself is synchronous: there
 * is no await point between "a dispatch needs a decision" and "state is known".
 * Writes are debounced and atomic (`tmp` then rename); a damaged file is moved
 * aside as `<path>.corrupt-<ts>` and replaced by an empty state instead of
 * failing activation.
 *
 * @module dsh-opencode-cache-router/state
 */

import { readFileSync, renameSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** On-disk format version; any other version is treated as damaged. */
export const STATE_VERSION = 1

const WRITE_DEBOUNCE_MS = 150
const WRITE_ATTEMPTS = 3

/**
 * @param {object} options
 * @param {string} options.path - absolute state file path.
 * @param {number} options.maxSessions - LRU bound.
 * @param {(message: string) => void} [options.warn] - diagnostics sink.
 * @param {() => number} [options.now] - clock, injectable for tests.
 * @returns {object} the store.
 */
export function createState({ path, maxSessions, warn = () => {}, now = () => Date.now() }) {
  const state = { version: STATE_VERSION, sessions: {}, stats: emptyStats() }
  let timer = null
  let writing = null
  let disposed = false

  function backupDamaged() {
    try {
      renameSync(path, `${path}.corrupt-${Date.now()}`)
      warn(`state file was damaged; moved aside: ${path}`)
    } catch (error) {
      warn(`state file could not be moved aside: ${error?.message ?? error}`)
    }
  }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (!parsed || parsed.version !== STATE_VERSION || typeof parsed.sessions !== 'object') {
      throw new Error('unexpected state document')
    }
    state.sessions = parsed.sessions
    state.stats = { ...emptyStats(), ...(parsed.stats ?? {}) }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      state.sessions = {}
      state.stats = emptyStats()
      backupDamaged()
    }
  }

  function snapshotText() {
    return JSON.stringify({ version: STATE_VERSION, sessions: state.sessions, stats: state.stats })
  }

  async function writeOnce() {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${now()}.tmp`
    await writeFile(tmp, snapshotText(), 'utf8')
    await rename(tmp, path)
  }

  async function flushNow() {
    if (writing) await writing
    writing = (async () => {
      let lastError = null
      for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
        try {
          await writeOnce()
          return
        } catch (error) {
          lastError = error
          await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt))
        }
      }
      warn(`state could not be written: ${lastError?.message ?? lastError}`)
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
    }, WRITE_DEBOUNCE_MS)
    // A pending state write must not keep the Host process alive on its own.
    timer.unref?.()
  }

  /** Evict the least recently active Sessions beyond the bound. */
  function evict() {
    const entries = Object.entries(state.sessions)
    if (entries.length <= maxSessions) return
    entries
      .sort((a, b) => (a[1].lastActivityAt ?? 0) - (b[1].lastActivityAt ?? 0))
      .slice(0, entries.length - maxSessions)
      .forEach(([id]) => delete state.sessions[id])
  }

  const store = {
    /** @returns {object | null} the stored Session, without creating one. */
    get(sessionId) {
      return Object.hasOwn(state.sessions, sessionId) ? state.sessions[sessionId] : null
    },
    /** Persist one Session record. */
    put(sessionId, record) {
      state.sessions[sessionId] = record
      evict()
      schedule()
      return record
    },
    /** Read-only view for the status payload. */
    view() {
      return { sessions: state.sessions, stats: state.stats }
    },
    /** Aggregate counters updated by the Host after each decision/sample. */
    count(action, reason) {
      state.stats.requests += 1
      state.stats.byReason[reason] = (state.stats.byReason[reason] ?? 0) + 1
      if (action === 'rotate') state.stats.rotations += 1
      else if (action === 'keep') state.stats.keeps += 1
      else if (action === 'create') state.stats.creates += 1
      else state.stats.passes += 1
      schedule()
    },
    /** Flush pending writes now (used by tests and disposal). */
    async flush() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      await flushNow()
    },
    /** Stop accepting writes and flush what is pending. */
    async dispose() {
      disposed = true
      await store.flush()
    },
  }
  return store
}

function emptyStats() {
  return { requests: 0, rotations: 0, keeps: 0, creates: 0, passes: 0, byReason: {} }
}
