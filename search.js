/**
 * Read-only search over DSH session archives.
 *
 * Source of truth: `<home>/.dsh/sessions/<workspace-slug>/<session-dir>/session.v4.jsonl.zstd`.
 * Every archive is decoded once (multi-frame zstd), reduced to conversation records
 * (user / assistant / optional tool text) and cached by `mtime:size`. Nothing here
 * writes, migrates or truncates a session file.
 *
 * One query scans a time-boxed slice of archives and returns a cursor, because a
 * cold pass over every archive on this machine costs ~10 s of zstd frame decoding.
 *
 * @module ploop-history-search/search
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { decodeSessionArchive } from './zstd-frames.js'

const DEFAULT_ROOT = path.join(os.homedir(), '.dsh', 'sessions')
const TYPE_PREFIX = /^\{"type":"([a-z0-9/-]+)"/u
const RECORD_ROLES = new Set(['user', 'assistant', 'tool'])

/**
 * @param {object} [options]
 * @param {string} [options.sessionsRoot]
 * @param {number} [options.perSessionHits]
 * @param {number} [options.limit]
 * @param {number} [options.maxRecordChars]
 * @param {number} [options.maxCachedSessions]
 * @param {boolean} [options.includeToolOutput]
 * @param {number} [options.timeBudgetMs]
 * @param {number} [options.batchArchives]
 */
export function createArchiveSearcher(options = {}) {
  const root = resolveRoot(options.sessionsRoot)
  const perSessionHits = clampInt(options.perSessionHits, 3, 1, 20)
  const defaultLimit = clampInt(options.limit, 40, 1, 200)
  const maxRecordChars = clampInt(options.maxRecordChars, 8000, 400, 200000)
  const maxCachedSessions = clampInt(options.maxCachedSessions, 160, 16, 1000)
  const includeToolOutput = options.includeToolOutput !== false
  const recordsPerSession = clampInt(options.recordsPerSession, 6000, 200, 40000)
  const timeBudgetMs = clampInt(options.timeBudgetMs, 2500, 200, 20000)
  const batchArchives = clampInt(options.batchArchives, 40, 1, 500)

  /** @type {Map<string, any>} insertion order doubles as the LRU order */
  const cache = new Map()
  let decodedCount = 0
  let decodeMs = 0

  /**
   * @param {URLSearchParams} params
   * @returns {{ status: number, body: any }}
   */
  function handle(params) {
    const action = params.get('action') || 'search'
    if (action === 'health' || action === 'stats') return { status: 200, body: stats() }
    if (action === 'session') return sessionDetail(params)
    return search(params)
  }

  function stats() {
    const archives = listArchives(root)
    let bytes = 0
    for (const item of archives) bytes += item.size
    return {
      ok: true,
      root,
      node: process.versions.node,
      archives: archives.length,
      archiveBytes: bytes,
      cachedSessions: cache.size,
      decodedCount,
      decodeMs,
      toolOutputIndexed: includeToolOutput,
      timeBudgetMs,
    }
  }

  function sessionDetail(params) {
    const id = (params.get('id') || '').trim()
    if (!id) return failure(400, '缺少 id 参数')
    const limit = clampInt(params.get('limit'), 200, 1, 2000)
    const archives = listArchives(root)
    const hit = archives.find((item) => item.sessionId === id || item.dir === id)
    if (!hit) return failure(404, `找不到会话：${id}`)
    let session
    try {
      session = loadSession(hit)
    } catch (error) {
      return failure(500, `读取会话失败：${message(error)}`)
    }
    const records = session.records.slice(-limit).map((record) => ({
      seq: record.seq,
      time: record.time,
      role: record.role,
      text: record.text,
    }))
    return {
      status: 200,
      body: {
        ok: true,
        session: describe(hit, session),
        total: session.records.length,
        records,
      },
    }
  }

  function search(params) {
    const started = Date.now()
    const query = (params.get('q') || '').trim()
    if (!query) return failure(400, '缺少 q 参数')
    const role = normalizeRole(params.get('role'))
    const useRegex = truthy(params.get('regex'))
    const caseSensitive = truthy(params.get('cs'))
    const withTools = truthy(params.get('tools')) && includeToolOutput
    const per = clampInt(params.get('per'), perSessionHits, 1, 20)
    const limit = clampInt(params.get('limit'), defaultLimit, 1, 200)

    let matcher
    try {
      matcher = compileMatcher(query, { regex: useRegex, caseSensitive })
    } catch (error) {
      return failure(400, `正则不合法：${message(error)}`)
    }

    const archives = listArchives(root)
    const from = clampInt(params.get('cursor'), 0, 0, Math.max(0, archives.length))
    const sessions = []
    const failures = []
    let hitTotal = 0
    let scannedRecords = 0
    let cursor = from
    let scanned = 0
    let stoppedForTime = false

    while (cursor < archives.length) {
      if (scanned >= batchArchives) break
      if (scanned > 0 && Date.now() - started >= timeBudgetMs) {
        stoppedForTime = true
        break
      }
      const archive = archives[cursor]
      cursor += 1
      scanned += 1
      let session
      try {
        session = loadSession(archive)
      } catch (error) {
        if (failures.length < 5) failures.push({ sessionId: archive.sessionId, error: message(error) })
        continue
      }
      const titleHit = typeof session.title === 'string' && Boolean(matcher(collapse(session.title)))
      const hits = []
      for (const record of session.records) {
        if (!RECORD_ROLES.has(record.role)) continue
        if (role !== 'all' && record.role !== role) continue
        if (record.role === 'tool' && !withTools) continue
        scannedRecords += 1
        const found = matcher(record.text)
        if (!found) continue
        hitTotal += 1
        if (hits.length >= per) continue
        hits.push({
          seq: record.seq,
          time: record.time,
          role: record.role,
          snippet: buildSnippet(record.text, found),
        })
      }
      if (hits.length > 0 || titleHit) {
        sessions.push({
          ...describe(archive, session),
          hitCount: hits.length,
          titleHit,
          hits,
        })
      }
    }

    const done = cursor >= archives.length
    sessions.sort((a, b) => {
      if (a.titleHit !== b.titleHit) return a.titleHit ? -1 : 1
      return b.mtime - a.mtime
    })

    return {
      status: 200,
      body: {
        ok: true,
        query,
        role,
        regex: useRegex,
        caseSensitive,
        tools: withTools,
        tookMs: Date.now() - started,
        archives: archives.length,
        batch: { from, to: cursor, scanned, timeLimited: stoppedForTime },
        cursor: done ? null : cursor,
        done,
        sessionsReturned: Math.min(sessions.length, limit),
        sessionsMatched: sessions.length,
        hitTotal,
        scannedRecords,
        sessions: sessions.slice(0, limit),
        failures,
        stats: {
          cached: cache.size,
          decoded: decodedCount,
          decodeMs,
        },
      },
    }
  }

  /** @param {any} archive */
  function loadSession(archive) {
    const stat = fs.statSync(archive.file)
    const key = `${stat.mtimeMs}:${stat.size}`
    const cached = cache.get(archive.file)
    if (cached && cached.key === key) {
      cache.delete(archive.file)
      cache.set(archive.file, cached)
      return cached
    }
    const started = Date.now()
    const raw = fs.readFileSync(archive.file)
    const decoded = decodeSessionArchive(raw)
    decodedCount += 1
    decodeMs += Date.now() - started
    const parsed = parseArchive(decoded.text, {
      maxRecordChars,
      recordsPerSession,
      includeToolOutput,
    })
    const entry = {
      key,
      frames: decoded.frames,
      broken: decoded.broken,
      bytes: decoded.bytes,
      title: parsed.title,
      cwd: parsed.cwd,
      createdAt: parsed.createdAt,
      eventId: parsed.sessionId,
      records: parsed.records,
    }
    cache.set(archive.file, entry)
    while (cache.size > maxCachedSessions) {
      const oldest = cache.keys().next()
      if (oldest.done) break
      cache.delete(oldest.value)
    }
    return entry
  }

  return { handle, stats, search, root }
}

/**
 * Parse one decoded archive into conversation records. Only lines that carry
 * indexable text are JSON-parsed: assistant events also carry the whole token
 * stream, so parsing every line would dominate the cost.
 */
function parseArchive(text, limits) {
  let sessionId = null
  let cwd = null
  let createdAt = null
  let title = null
  const records = []
  const lines = text.split('\n')
  for (const line of lines) {
    if (!line) continue
    const type = typeOf(line)
    if (!type) continue
    if (type === 'session') {
      const event = parseLine(line)
      if (event) {
        sessionId = typeof event.id === 'string' ? event.id : sessionId
        cwd = typeof event.cwd === 'string' ? event.cwd : cwd
        createdAt = typeof event.createdAt === 'number' ? event.createdAt : createdAt
      }
      continue
    }
    if (type === 'session/title') {
      const event = parseLine(line)
      const value = event && event.data && event.data.title
      if (typeof value === 'string' && value.trim()) title = value.trim()
      continue
    }
    if (type === 'user/message') {
      const event = parseLine(line)
      if (!event || !event.data) continue
      pushRecord(records, {
        seq: event.seq,
        time: event.time,
        role: 'user',
        text: blocksText(event.data.content, limits.maxRecordChars),
      }, limits)
      continue
    }
    if (type === 'assistant/message') {
      const event = parseLine(line)
      const message = event && event.data && event.data.message
      if (!message) continue
      pushRecord(records, {
        seq: event.seq,
        time: event.time,
        role: 'assistant',
        text: blocksText(message.content, limits.maxRecordChars),
      }, limits)
      continue
    }
    if (limits.includeToolOutput && type.startsWith('tool/')) {
      const event = parseLine(line)
      if (!event) continue
      const record = toolRecord(event, limits.maxRecordChars)
      if (record) pushRecord(records, record, limits)
    }
  }
  return { sessionId, cwd, createdAt, title, records }
}

function toolRecord(event, max) {
  const data = event.data || {}
  const name = typeof data.name === 'string' ? data.name : typeof data.tool === 'string' ? data.tool : ''
  const pieces = []
  if (name) pieces.push(name)
  for (const value of [data.arguments, data.input, data.args, data.result, data.output, data.content, data.value]) {
    const text = deepText(value, max)
    if (text) pieces.push(text)
  }
  const text = cap(pieces.join('\n').trim(), max)
  if (!text) return null
  return { seq: event.seq, time: event.time, role: 'tool', text }
}

function deepText(value, max, depth = 0) {
  if (value == null || depth > 4) return ''
  if (typeof value === 'string') return cap(value, max)
  if (Array.isArray(value)) return blocksText(value, max)
  if (typeof value === 'object') {
    if (Array.isArray(value.content)) return blocksText(value.content, max)
    if (typeof value.text === 'string') return cap(value.text, max)
    try {
      return cap(JSON.stringify(value), max)
    } catch {
      return ''
    }
  }
  return ''
}

function blocksText(content, max) {
  if (!Array.isArray(content)) return ''
  const parts = []
  let total = 0
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    const text = typeof block.text === 'string' ? block.text : null
    if (!text) continue
    parts.push(text)
    total += text.length
    if (total >= max) break
  }
  return cap(parts.join('\n'), max)
}

function pushRecord(records, record, limits) {
  if (!record || !record.text) return
  records.push(record)
  if (records.length > limits.recordsPerSession) records.shift()
}

function typeOf(line) {
  const match = TYPE_PREFIX.exec(line)
  return match ? match[1] : null
}

function parseLine(line) {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

function compileMatcher(query, options) {
  if (options.regex) {
    const expression = new RegExp(query, options.caseSensitive ? 'g' : 'gi')
    return (text) => {
      expression.lastIndex = 0
      const found = expression.exec(text)
      return found && found[0].length > 0 ? { index: found.index, length: found[0].length } : null
    }
  }
  const needle = options.caseSensitive ? query : query.toLowerCase()
  if (!needle) return () => null
  return (text) => {
    const haystack = options.caseSensitive ? text : text.toLowerCase()
    const index = haystack.indexOf(needle)
    return index < 0 ? null : { index, length: needle.length }
  }
}

function buildSnippet(text, found, before = 44, after = 76) {
  const start = Math.max(0, found.index - before)
  const end = Math.min(text.length, found.index + found.length + after)
  const pre = collapse(text.slice(start, found.index))
  const hit = text.slice(found.index, found.index + found.length)
  const post = collapse(text.slice(found.index + found.length, end))
  return {
    pre: (start > 0 ? '…' : '') + pre,
    match: hit,
    post: post + (end < text.length ? '…' : ''),
  }
}

function collapse(text) {
  return String(text).replace(/\s+/gu, ' ')
}

function describe(archive, session) {
  return {
    sessionId: session.eventId || archive.sessionId,
    title: session.title || '',
    cwd: session.cwd || '',
    workspaceSlug: archive.workspaceSlug,
    createdAt: session.createdAt,
    mtime: archive.mtime,
    bytes: archive.size,
    frames: session.frames,
    broken: session.broken,
  }
}

/** @returns {Array<{ file: string, dir: string, sessionId: string, workspaceSlug: string, mtime: number, size: number }>} */
function listArchives(root) {
  const results = []
  let workspaces = []
  try {
    workspaces = fs.readdirSync(root, { withFileTypes: true })
  } catch {
    return results
  }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue
    const workspaceDir = path.join(root, workspace.name)
    let sessions = []
    try {
      sessions = fs.readdirSync(workspaceDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      const file = path.join(workspaceDir, session.name, 'session.v4.jsonl.zstd')
      let stat
      try {
        stat = fs.statSync(file)
      } catch {
        continue
      }
      if (!stat.isFile()) continue
      results.push({
        file,
        dir: session.name,
        sessionId: session.name.startsWith('session-') ? session.name : `session-${session.name}`,
        workspaceSlug: workspace.name,
        mtime: stat.mtimeMs,
        size: stat.size,
      })
    }
  }
  results.sort((a, b) => b.mtime - a.mtime)
  return results
}

function resolveRoot(configured) {
  const value = typeof configured === 'string' ? configured.trim() : ''
  if (value) return path.resolve(value)
  return DEFAULT_ROOT
}

function normalizeRole(value) {
  return value === 'user' || value === 'assistant' || value === 'tool' ? value : 'all'
}

function truthy(value) {
  return value === '1' || value === 'true' || value === 'yes'
}

function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(typeof value === 'string' ? value : String(value ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, parsed))
}

function cap(text, max) {
  const value = String(text)
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function failure(status, error) {
  return { status, body: { ok: false, error } }
}

function message(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}
