/**
 * Version comparison for the update notice.
 *
 * Versions look like `0.5.1`, `0.6.0-rc.2`, `1.0.0+build`. We compare the
 * numeric triple, then treat a pre-release suffix as *older* than the same
 * release without one, which is what `semver` does.
 *
 * @module dsh-opencode-cache-router/update
 */

/**
 * @param {string} version
 * @returns {{numbers: number[], pre: string|null}}
 */
export function parseVersion(version) {
  const text = typeof version === 'string' ? version.trim().replace(/^v/i, '') : ''
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(text)
  if (match === null) return { numbers: [], pre: null }
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: typeof match[4] === 'string' ? match[4] : null,
  }
}

/**
 * True when `candidate` is newer than `current`.
 *
 * @param {string} current
 * @param {string} candidate
 * @returns {boolean}
 */
export function isNewer(current, candidate) {
  const a = parseVersion(current)
  const b = parseVersion(candidate)
  if (b.numbers.length === 0) return false
  if (a.numbers.length === 0) return true
  for (let index = 0; index < 3; index += 1) {
    if (b.numbers[index] !== a.numbers[index]) return b.numbers[index] > a.numbers[index]
  }
  // Same numeric triple: a release beats a pre-release of that release.
  if (a.pre !== null && b.pre === null) return true
  if (a.pre === null && b.pre !== null) return false
  return false
}

/**
 * The tarball install command shown in the notice.
 *
 * @param {string} repo - `owner/name`.
 * @param {string} version - tag or version (`v0.6.0` / `0.6.0`).
 * @param {string} packageName
 * @returns {string}
 */
export function installCommand(repo, version, packageName) {
  const tag = typeof version === 'string' && version.startsWith('v') ? version : `v${version}`
  return `dsh plugin --profile <profile> add https://github.com/${repo}/releases/download/${tag}/${packageName}-${tag.slice(1)}.tgz`
}
