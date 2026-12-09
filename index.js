/**
 * Host half of the history-search bundle: one authenticated, read-only GET route
 * that answers from the session archives. The Client half renders the panel; this
 * half never writes, never calls a model and never touches the network.
 *
 * @module ploop-history-search
 */
import { createArchiveSearcher } from './search.js'

/** @type {string[]} the route lives on the authenticated `/api` channel */
export const inject = ['connection']

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} [config] row config from `cordis.patch.yml`
 */
export function apply(ctx, config = {}) {
  const searcher = createArchiveSearcher({
    sessionsRoot: config.sessionsRoot,
    perSessionHits: config.perSessionHits,
    limit: config.limit,
    maxRecordChars: config.maxRecordChars,
    maxCachedSessions: config.maxCachedSessions,
    recordsPerSession: config.recordsPerSession,
    includeToolOutput: config.includeToolOutput,
  })

  ctx.effect(() => {
    const dispose = ctx.connection.fetch.register({
      path: '/api/ploop-history-search',
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const url = new URL(request.url, 'http://127.0.0.1')
          const { status, body } = searcher.handle(url.searchParams)
          return respond(body, status)
        } catch (error) {
          return respond({ ok: false, error: describeError(error) }, 500)
        }
      },
    })
    return () => {
      void dispose()
    }
  })
}

/**
 * @param {unknown} body
 * @param {number} status
 */
function respond(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function describeError(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}
