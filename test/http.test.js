import assert from 'node:assert/strict'
import test from 'node:test'

import { createStatusHandler } from '../lib/http.js'

function fakeResponse() {
  return {
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.body = body ?? null
    },
  }
}

test('GET returns the status document with caching disabled', async () => {
  const handler = createStatusHandler({ getPayload: () => ({ ok: true, hello: 'world' }) })
  const res = fakeResponse()
  await handler({ method: 'GET' }, res)
  assert.equal(res.status, 200)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(res.body), { ok: true, hello: 'world' })
})

test('HEAD returns headers without a body', async () => {
  const handler = createStatusHandler({ getPayload: () => ({ ok: true }) })
  const res = fakeResponse()
  await handler({ method: 'HEAD' }, res)
  assert.equal(res.status, 200)
  assert.equal(res.body, null)
})

test('any non-GET method answers 405 with an Allow header', async () => {
  const handler = createStatusHandler({ getPayload: () => ({ ok: true }) })
  const res = fakeResponse()
  await handler({ method: 'POST' }, res)
  assert.equal(res.status, 405)
  assert.equal(res.headers.allow, 'GET, HEAD')
  assert.equal(JSON.parse(res.body).error, 'method-not-allowed')
})

test('a failing payload builder answers 500 instead of throwing', async () => {
  const warnings = []
  const handler = createStatusHandler({
    getPayload: () => {
      throw new Error('boom')
    },
    warn: (message) => warnings.push(message),
  })
  const res = fakeResponse()
  await handler({ method: 'GET' }, res)
  assert.equal(res.status, 500)
  assert.equal(JSON.parse(res.body).error, 'status-unavailable')
  assert.equal(warnings.length, 1)
})

test('an async payload builder is awaited', async () => {
  const handler = createStatusHandler({ getPayload: async () => ({ ok: true, routes: { models: 2 } }) })
  const res = fakeResponse()
  await handler({ method: 'GET' }, res)
  assert.equal(res.status, 200)
  assert.deepEqual(JSON.parse(res.body), { ok: true, routes: { models: 2 } })
})

test('a rejecting async payload builder answers 500 instead of crashing', async () => {
  // This is the shape that once escaped as an unhandled rejection and killed
  // the host: a live service lookup inside the payload.
  const warnings = []
  const handler = createStatusHandler({
    getPayload: async () => {
      throw new Error('no adapter registered')
    },
    warn: (message) => warnings.push(message),
  })
  const res = fakeResponse()
  await handler({ method: 'GET' }, res)
  assert.equal(res.status, 500)
  assert.equal(JSON.parse(res.body).error, 'status-unavailable')
  assert.equal(warnings.length, 1)
})


function fakePostRequest(headers, body = {}) {
  return {
    method: 'POST',
    headers,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(body))
    },
  }
}

test('a cross-origin POST is rejected before any action runs', async () => {
  let ran = 0
  const handler = createStatusHandler({
    getPayload: () => ({ ok: true }),
    actions: async () => { ran += 1; return { ran } },
  })
  const res = fakeResponse()
  await handler(fakePostRequest({ origin: 'https://evil.example', host: '127.0.0.1:5173' }), res)
  assert.equal(res.status, 403)
  assert.equal(ran, 0)
  assert.equal(JSON.parse(res.body).error, 'cross-origin-rejected')
})

test('a same-origin POST and a local POST without Origin both run', async () => {
  const handler = createStatusHandler({
    getPayload: () => ({ ok: true }),
    actions: async () => ({ done: true }),
  })
  const same = fakeResponse()
  await handler(fakePostRequest({ origin: 'http://127.0.0.1:5173', host: '127.0.0.1:5173' }), same)
  assert.equal(same.status, 200)
  const local = fakeResponse()
  await handler(fakePostRequest({}), local)
  assert.equal(local.status, 200)
})

test('the status route admits loopback anonymously and keeps remote callers authenticated', async () => {
  const { statusRouteAuth } = await import('../lib/http.js')
  assert.equal(statusRouteAuth({ socket: { remoteAddress: '127.0.0.1' } }), 'anonymous')
  assert.equal(statusRouteAuth({ socket: { remoteAddress: '::1' } }), 'anonymous')
  assert.equal(statusRouteAuth({ socket: { remoteAddress: '::ffff:127.0.0.1' } }), 'anonymous')
  assert.equal(statusRouteAuth({ socket: { remoteAddress: '192.168.1.20' } }), 'required')
  assert.equal(statusRouteAuth({}), 'anonymous')
})
