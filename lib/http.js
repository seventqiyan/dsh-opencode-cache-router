/**
 * HTTP handling for the status endpoint. Kept free of Host types so the whole
 * surface can be exercised with a fake request/response pair.
 *
 * @module dsh-opencode-cache-router/http
 */

function sendJson(res, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
    ...extraHeaders,
  })
  res.end(text)
}

async function readJsonBody(req, limit = 64 * 1024) {
  if (typeof req?.[Symbol.asyncIterator] !== 'function') return null
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return null
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('request body is not JSON')
  }
}

/**
 * @param {object} options
 * @param {() => object} options.getPayload
 * @param {(body: object) => Promise<object>} [options.actions] - POST action dispatcher.
 * @param {(message: string) => void} [options.warn]
 */
/**
 * Local control actions must not be triggerable by another site the browser
 * happens to have open. Browsers send Origin on cross-origin writes; a local
 * call without Origin (curl, the DSH UI itself) is allowed.
 *
 * @param {object} req
 * @returns {boolean}
 */
function sameOrigin(req) {
  const origin = req?.headers?.origin
  if (typeof origin !== 'string' || origin === '') return true
  const host = req?.headers?.host
  if (typeof host !== 'string' || host === '') return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/**
 * Admission policy for the status route on DSH 0.3.0+.
 *
 * 0.3.0 gives every web route an authentication policy and defaults it to
 * `required`; a route registered without one answers 401 to every caller that
 * carries no browser cookie — including the local desktop shell. Loopback (and
 * in-process) callers are admitted anonymously as they were before 0.3.0, while
 * anything arriving over the network still needs a real credential.
 *
 * Older DSH ignores the `auth` field entirely, so the same object is safe there.
 *
 * @param {object} request - WebAuthRequest from the host webserver.
 * @returns {'anonymous' | 'required'} the policy for this request.
 */
export function statusRouteAuth(request) {
  const socket = request?.socket
  // No transport: an in-process read, which the host already admitted.
  if (socket === undefined || socket === null) return 'anonymous'
  const address = typeof socket.remoteAddress === 'string' ? socket.remoteAddress : ''
  const loopback = address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
  return loopback ? 'anonymous' : 'required'
}

export function createStatusHandler({ getPayload, actions = null, warn = () => {} }) {
  return async function statusHandler(req, res) {
    const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'

    if (method === 'POST' || method === 'PUT') {
      if (!sameOrigin(req)) {
        sendJson(res, 403, { ok: false, error: 'cross-origin-rejected' })
        return
      }
      if (typeof actions !== 'function') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed', allow: 'GET, HEAD' }, { allow: 'GET, HEAD' })
        return
      }
      try {
        const body = (await readJsonBody(req)) ?? {}
        const result = await actions(body)
        sendJson(res, 200, { ok: true, ...result })
      } catch (error) {
        warn(`action failed: ${error?.message ?? error}`)
        sendJson(res, 400, { ok: false, error: 'action-failed', message: String(error?.message ?? error).slice(0, 200) })
      }
      return
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method-not-allowed', allow: 'GET, HEAD, POST' }, { allow: 'GET, HEAD, POST' })
      return
    }

    let body
    try {
      // `getPayload` may be async: a payload that reads a live service needs to
      // await it, and a rejection there must stay a 500 rather than escape as an
      // unhandled rejection that takes the whole host down.
      body = JSON.stringify(await getPayload())
    } catch (error) {
      warn(`status payload failed: ${error?.message ?? error}`)
      sendJson(res, 500, { ok: false, error: 'status-unavailable' })
      return
    }

    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(method === 'HEAD' ? undefined : body)
  }
}
