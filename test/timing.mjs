// 冷启动耗时拆分：读盘 / 解压 / JSON.parse（验证后删除）
import fs from 'node:fs'
import path from 'node:path'
import { decodeSessionArchive } from '../zstd-frames.js'

const root = path.join(process.env.USERPROFILE || '', '.dsh', 'sessions')
const files = []
for (const ws of fs.readdirSync(root, { withFileTypes: true })) {
  if (!ws.isDirectory()) continue
  const wsDir = path.join(root, ws.name)
  for (const s of fs.readdirSync(wsDir, { withFileTypes: true })) {
    if (!s.isDirectory()) continue
    const f = path.join(wsDir, s.name, 'session.v4.jsonl.zstd')
    if (fs.existsSync(f)) files.push(f)
  }
}
let readMs = 0, decodeMs = 0, splitMs = 0, parseMs = 0, bytes = 0, linesTotal = 0, parsed = 0
const t0 = Date.now()
for (const f of files) {
  let t = Date.now()
  const raw = fs.readFileSync(f)
  readMs += Date.now() - t
  bytes += raw.length
  t = Date.now()
  const decoded = decodeSessionArchive(raw)
  decodeMs += Date.now() - t
  t = Date.now()
  const lines = decoded.text.split('\n')
  splitMs += Date.now() - t
  linesTotal += lines.length
  t = Date.now()
  for (const line of lines) {
    if (!line) continue
    if (line.startsWith('{"type":"user/message"') || line.startsWith('{"type":"assistant/message"') || line.startsWith('{"type":"tool/')) {
      try { JSON.parse(line); parsed++ } catch {}
    }
  }
  parseMs += Date.now() - t
}
console.log(JSON.stringify({ files: files.length, bytes, linesTotal, parsed, totalMs: Date.now() - t0, readMs, decodeMs, splitMs, parseMs }))
