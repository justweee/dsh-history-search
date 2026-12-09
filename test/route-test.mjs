/**
 * Route wiring test: build the plugin with a fake Host context and call the
 * registered handler directly, so path, method and response shape are verified
 * without a browser session.
 * Run: ELECTRON_RUN_AS_NODE=1 "<dsh exe>" test/route-test.mjs
 */
import assert from 'node:assert/strict'
import { apply } from '../index.js'

const registered = []
const ctx = {
  effect(fn) {
    const dispose = fn()
    registered.push({ kind: 'effect', dispose })
    return () => {}
  },
  connection: {
    fetch: {
      register(route) {
        registered.push({ kind: 'route', route })
        return async () => {}
      },
    },
  },
}

apply(ctx, { timeBudgetMs: 3000, limit: 5 })

const route = registered.find((entry) => entry.kind === 'route').route
assert.equal(route.path, '/api/ploop-history-search')
assert.deepEqual([...route.methods], ['GET'])
assert.equal(typeof route.fetch, 'function')

const health = await route.fetch(new Request('http://127.0.0.1/api/ploop-history-search?action=health'))
assert.equal(health.status, 200)
assert.match(health.headers.get('content-type') || '', /application\/json/u)
const healthBody = await health.json()
assert.equal(healthBody.ok, true)
assert.ok(healthBody.archives > 0)

const missing = await route.fetch(new Request('http://127.0.0.1/api/ploop-history-search'))
assert.equal(missing.status, 400)
assert.equal((await missing.json()).ok, false)

const bad = await route.fetch(new Request('http://127.0.0.1/api/ploop-history-search?q=%5B(a-&regex=1'))
assert.equal(bad.status, 400)

// 真实查询：交叉工作区至少要能搜到会话，并带上片段
const search = await route.fetch(new Request('http://127.0.0.1/api/ploop-history-search?q=%E6%8F%92%E4%BB%B6&limit=5&per=2'))
assert.equal(search.status, 200)
const body = await search.json()
assert.equal(body.ok, true)
assert.ok(body.sessions.length > 0, 'no session matched 插件')
assert.ok(body.sessions[0].hits.length > 0)
assert.ok(typeof body.cursor === 'number' || body.done === true)

console.log(JSON.stringify({
  ok: true,
  archives: healthBody.archives,
  path: route.path,
  matched: body.sessionsMatched,
  hitTotal: body.hitTotal,
  tookMs: body.tookMs,
  done: body.done,
  cursor: body.cursor,
  firstSession: body.sessions[0].sessionId,
  firstSnippet: body.sessions[0].hits[0].snippet.match,
}))
console.log('RESULT OK')
