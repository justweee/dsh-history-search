// 比较：流式 zstd 解压 vs 逐帧解压（验证后删除）
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { decodeSessionArchive, listZstdFrames } from '../zstd-frames.js'

const root = path.join(process.env.USERPROFILE || '', '.dsh', 'sessions')
const files = []
for (const ws of fs.readdirSync(root, { withFileTypes: true })) {
  if (!ws.isDirectory()) continue
  const wsDir = path.join(root, ws.name)
  for (const s of fs.readdirSync(wsDir, { withFileTypes: true })) {
    if (!s.isDirectory()) continue
    const f = path.join(wsDir, s.name, 'session.v4.jsonl.zstd')
    if (fs.existsSync(f)) files.push({ f, size: fs.statSync(f).size })
  }
}
files.sort((a, b) => b.size - a.size)
const target = files[0]
const raw = fs.readFileSync(target.f)

const t0 = Date.now()
const frames = listZstdFrames(raw)
const t1 = Date.now()
const byFrame = decodeSessionArchive(raw)
const t2 = Date.now()

const streamed = await new Promise((resolve, reject) => {
  const chunks = []
  const stream = zlib.createZstdDecompress()
  stream.on('data', (c) => chunks.push(c))
  stream.on('end', () => resolve(Buffer.concat(chunks)))
  stream.on('error', reject)
  stream.end(raw)
})
const t3 = Date.now()

console.log(JSON.stringify({
  file: path.basename(path.dirname(target.f)),
  bytes: raw.length,
  frames: frames.length,
  frameWalkMs: t1 - t0,
  frameDecodeMs: t2 - t1,
  frameBytes: byFrame.bytes,
  streamMs: t3 - t2,
  streamBytes: streamed.length,
  identical: streamed.length === byFrame.bytes,
}))
