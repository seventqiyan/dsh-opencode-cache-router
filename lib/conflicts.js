/**
 * Coexistence detection.
 *
 * Several published OpenCode plugins all write `x-opencode-session`. Installing
 * two of them means one silently wins every dispatch, and the cache benefit
 * disappears while both panels claim to manage routing. This module watches the
 * profile for those packages so the router can step back to observe-only mode
 * instead of fighting for the header.
 *
 * @module dsh-opencode-cache-router/conflicts
 */

import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

/** Packages known to own or rewrite `x-opencode-session` for the same routes. */
export const COMPETITORS = Object.freeze([
  'dsh-opencode-go',
  'dsh-opencode-go-router',
  'dsh-opencode-routing',
  'dsh-opencode-session',
])

/**
 * @param {object} options
 * @param {string | null | undefined} options.profileDir - `DSH_PROFILE_DIR`; absent means no profile.
 * @param {readonly string[]} [options.competitors] - package names to look for.
 * @param {(path: string) => Promise<string>} [options.readText] - injectable reader.
 * @param {(path: string) => Promise<string[]>} [options.listDir] - injectable directory listing.
 * @returns {Promise<{checkedAt: number, profileDir: string | null, packages: {name: string, version: string | null, source: string}[]}>}
 */
export async function detectConflicts({
  profileDir,
  competitors = COMPETITORS,
  readText = (path) => readFile(path, 'utf8'),
  listDir = (path) => readdir(path),
  now = () => Date.now(),
}) {
  const result = { checkedAt: now(), profileDir: profileDir ?? null, packages: [] }
  if (!profileDir) return result

  const found = new Map()
  const note = (name, version, source) => {
    if (!competitors.includes(name) || found.has(name)) return
    found.set(name, { name, version: version ?? null, source })
  }

  try {
    const manifest = JSON.parse(await readText(join(profileDir, 'package.json')))
    for (const [name, version] of Object.entries(manifest?.dependencies ?? {})) {
      note(name, typeof version === 'string' ? version : null, 'profile dependency')
    }
    for (const name of manifest?.dsh?.profile?.bundles ?? []) {
      if (typeof name === 'string') note(name, null, 'profile bundle')
    }
  } catch {
    // A profile without a readable manifest simply contributes no evidence.
  }

  try {
    for (const entry of await listDir(join(profileDir, 'node_modules'))) {
      const candidates = entry.startsWith('@')
        ? (await listDir(join(profileDir, 'node_modules', entry)).catch(() => [])).map((sub) => `${entry}/${sub}`)
        : [entry]
      for (const name of candidates) {
        if (!competitors.includes(name) || found.has(name)) continue
        try {
          const pkg = JSON.parse(await readText(join(profileDir, 'node_modules', name, 'package.json')))
          note(pkg?.name ?? name, typeof pkg?.version === 'string' ? pkg.version : null, 'node_modules')
        } catch {
          note(name, null, 'node_modules')
        }
      }
    }
  } catch {
    // No node_modules directory: nothing installed, nothing to report.
  }

  result.packages = [...found.values()]
  return result
}
