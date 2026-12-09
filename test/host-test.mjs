/**
 * Offline verification of the host half against the real archives on this machine.
 * Run: ELECTRON_RUN_AS_NODE=1 "<dsh exe>" test/host-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createArchiveSearcher } from '../search.js'

const searcher = createArchiveSearcher({})
const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`PASS ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error.message}`)
    process.exitCode = 1
  }
}
function search(params) {
  return searcher.handle(new URLSearchParams(params))
}
/** Follow the time-boxed cursor until the whole archive set is scanned. */
function searchAll(params) {
  const sessions = []
  let cursor = 0
  let hitTotal = 0
  let scannedRecords = 0
  let batches = 0
  let tookMs = 0
  for (;;) {
    const response = search({ ...params, cursor: String(cursor) })
    assert.equal(response.status, 200, `batch failed: ${response.body.error}`)
    batches += 1
    tookMs += response.body.tookMs
    hitTotal += response.body.hitTotal
    scannedRecords += response.body.scannedRecords
    sessions.push(...response.body.sessions)
    if (response.body.done) {
      return { sessions, hitTotal, scannedRecords, batches, tookMs, archives: response.body.archives, last: response.body }
    }
    cursor = response.body.cursor
    assert.ok(cursor > 0, 'cursor did not advance')
    assert.ok(batches < 100, 'cursor loop did not terminate')
  }
}

const stats = searcher.stats()
console.log('stats', JSON.stringify(stats))

check('archives discovered', () => {
  assert.ok(stats.archives > 0, 'no archive found')
})

check('missing q is a 400', () => {
  const response = search({})
  assert.equal(response.status, 400)
  assert.equal(response.body.ok, false)
})

check('invalid regex is a named 400', () => {
  const response = search({ q: '([a-', regex: '1' })
  assert.equal(response.status, 400)
  assert.match(response.body.error, /正则不合法/u)
})

check('a cold batch is time-boxed and hands back a cursor', () => {
  const first = search({ q: '配置', limit: '50' })
  assert.equal(first.status, 200)
  assert.ok(first.body.batch.scanned > 0)
  if (!first.body.done) {
    assert.ok(first.body.cursor >= first.body.batch.scanned, 'cursor must point past scanned archives')
    console.log('first batch', JSON.stringify(first.body.batch), 'tookMs', first.body.tookMs)
  }
})

// 找一个真的跨 ≥2 个工作区的词，并记录真实数字
const candidates = ['插件', '会话', '搜索', '豆包', '配置', 'DSH']
let chosen = null
for (const term of candidates) {
  const run = searchAll({ q: term, limit: '50', per: '2' })
  const workspaces = new Set(run.sessions.map((s) => s.workspaceSlug))
  console.log('probe', term, 'sessions', run.sessions.length, 'workspaces', workspaces.size, 'hits', run.hitTotal, 'batches', run.batches, 'warmMs', run.tookMs)
  if (!chosen && workspaces.size >= 2) chosen = { term, run, workspaces }
}

check('cross-workspace search works', () => {
  assert.ok(chosen, 'no candidate matched sessions in two workspaces')
  assert.ok(chosen.workspaces.size >= 2)
  const first = chosen.run.sessions[0]
  assert.ok(first.hits.length > 0)
  assert.ok(first.hits[0].snippet.match.length > 0)
  assert.ok(first.hits[0].snippet.pre.length + first.hits[0].snippet.post.length > 0)
})

check('multi-frame archives decode', () => {
  const run = searchAll({ q: chosen ? chosen.term : '插件', limit: '50', per: '1' })
  const frames = run.sessions.map((s) => s.frames)
  assert.ok(frames.some((value) => value > 1), `frames=${frames.join(',')}`)
})

check('role filter narrows to the requested role', () => {
  const term = chosen ? chosen.term : '插件'
  const user = searchAll({ q: term, role: 'user', limit: '20', per: '2' })
  for (const session of user.sessions) {
    for (const hit of session.hits) assert.equal(hit.role, 'user')
  }
  const assistant = searchAll({ q: term, role: 'assistant', limit: '20', per: '2' })
  for (const session of assistant.sessions) {
    for (const hit of session.hits) assert.equal(hit.role, 'assistant')
  }
})

check('case sensitivity changes the match set', () => {
  const loose = searchAll({ q: 'dsh', limit: '50', per: '1' })
  const strict = searchAll({ q: 'dsh', cs: '1', limit: '50', per: '1' })
  assert.ok(loose.hitTotal >= strict.hitTotal, 'case-sensitive search matched more than the loose one')
  for (const session of strict.sessions) {
    for (const hit of session.hits) assert.ok(hit.snippet.match.includes('dsh'), 'case-sensitive hit is not literal lowercase')
  }
})

check('tool output toggle changes the indexed surface', () => {
  const term = chosen ? chosen.term : '插件'
  const withTools = searchAll({ q: term, tools: '1', limit: '50', per: '3' })
  const without = searchAll({ q: term, limit: '50', per: '3' })
  assert.ok(withTools.scannedRecords >= without.scannedRecords)
  const toolHits = withTools.sessions.flatMap((s) => s.hits).filter((h) => h.role === 'tool')
  console.log('tool hits', toolHits.length, 'scanned', withTools.scannedRecords, without.scannedRecords)
})

check('session detail endpoint returns a transcript', () => {
  const term = chosen ? chosen.term : '插件'
  const run = searchAll({ q: term, limit: '1', per: '1' })
  const id = run.sessions[0].sessionId
  const detail = search({ action: 'session', id })
  assert.equal(detail.status, 200)
  assert.ok(detail.body.records.length > 0)
  assert.ok(detail.body.total >= detail.body.records.length, 'transcript was truncated past its own total')
})

// 只读性：所有归档的 size + mtime 在全部查询前后一致
const root = path.join(process.env.USERPROFILE || process.env.HOME || '', '.dsh', 'sessions')
function snapshot() {
  const map = new Map()
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else {
        const stat = fs.statSync(file)
        map.set(file, `${stat.size}:${stat.mtimeMs}`)
      }
    }
  }
  walk(root)
  return map
}
const before = snapshot()
searchAll({ q: '插件', tools: '1', limit: '50' })
searchAll({ q: '搜索', tools: '1', limit: '50' })
const after = snapshot()
check('archives are untouched by searching', () => {
  assert.equal(after.size, before.size)
  for (const [file, stamp] of before) assert.equal(after.get(file), stamp, `archive changed: ${file}`)
})

console.log(results.join('\n'))
console.log('RESULT', process.exitCode ? 'FAILED' : 'OK')
