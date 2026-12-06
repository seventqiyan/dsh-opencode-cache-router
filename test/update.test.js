import assert from 'node:assert/strict'
import test from 'node:test'

import { installCommand, isNewer, parseVersion } from '../lib/update.js'

test('parseVersion reads the numeric triple and pre-release suffix', () => {
  assert.deepEqual(parseVersion('v0.6.1').numbers, [0, 6, 1])
  assert.equal(parseVersion('0.6.0-rc.2').pre, 'rc.2')
  assert.deepEqual(parseVersion('garbage').numbers, [])
})

test('isNewer compares patch/minor/major and prefers releases over pre-releases', () => {
  assert.equal(isNewer('0.5.1', '0.6.0'), true)
  assert.equal(isNewer('0.6.0', '0.6.0'), false)
  assert.equal(isNewer('0.6.1', '0.6.0'), false)
  assert.equal(isNewer('0.6.0-rc.1', '0.6.0'), true)
  assert.equal(isNewer('0.6.0', '0.6.0-rc.1'), false)
  assert.equal(isNewer('1.0.0', 'not-a-version'), false)
})

test('installCommand points at the release asset', () => {
  const command = installCommand('owner/repo', '0.6.0', 'pkg')
  assert.equal(command, 'dsh plugin --profile <profile> add https://github.com/owner/repo/releases/download/v0.6.0/pkg-0.6.0.tgz')
})
